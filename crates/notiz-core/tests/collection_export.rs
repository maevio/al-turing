//! Collections and records in the exports (roadmap M7-8, IO-06, IO-11, IO-12, IO-15; D-76): the
//! lossless archive brings everything back, importing twice gives the same bytes, and CSV goes both
//! ways without losing a cell.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::io::Read;

use notiz_core::collection::csv::{self, CsvHeaders, CsvMapping};
use notiz_core::collection::{
    MANUAL_ORDER, PROPERTIES, Sort, TextMark, TextStyle, VIEWS, Value, ViewQuery,
};
use notiz_core::export::{MarkdownOptions, Node, Run, content_update};
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, Map, MapPrelim, Out, ReadTxn, Transact, Update};

mod common;

const OPTIONS: &[(&str, &str)] = &[("o1", "Markt"), ("o2", "Bäcker")];

fn schema_update() -> Vec<u8> {
    let doc = Doc::new();
    let properties = doc.get_or_insert_map(PROPERTIES);
    let views = doc.get_or_insert_map(VIEWS);
    let meta = doc.get_or_insert_map("meta");
    let mut txn = doc.transact_mut();
    meta.insert(&mut txn, "schemaVersion", Any::from(1_f64));
    for (at, (id, kind)) in [
        ("note", "text"),
        ("price", "number"),
        ("shop", "select"),
        ("tags", "multiSelect"),
        ("day", "date"),
        ("done", "checkbox"),
    ]
    .iter()
    .enumerate()
    {
        let entry = properties.insert(&mut txn, *id, MapPrelim::default());
        entry.insert(&mut txn, "name", format!("Name {id}"));
        entry.insert(&mut txn, "type", *kind);
        entry.insert(&mut txn, "sortKey", format!("a{at}"));
        entry.insert(&mut txn, "deletedAt", Any::Null);
        let config = entry.insert(&mut txn, "config", MapPrelim::default());
        config.insert(&mut txn, "decimals", Any::from(2_f64));
        let options = entry.insert(&mut txn, "options", MapPrelim::default());
        if matches!(*kind, "select" | "multiSelect") {
            for (place, (option, name)) in OPTIONS.iter().enumerate() {
                let item = options.insert(&mut txn, *option, MapPrelim::default());
                item.insert(&mut txn, "name", *name);
                item.insert(&mut txn, "color", "green");
                item.insert(&mut txn, "sortKey", format!("a{place}"));
                item.insert(&mut txn, "deletedAt", Any::Null);
            }
        }
    }
    let view = views.insert(&mut txn, "board", MapPrelim::default());
    view.insert(&mut txn, "layout", "board");
    view.insert(&mut txn, "name", "Nach Laden");
    view.insert(&mut txn, "sortKey", "a1");
    view.insert(
        &mut txn,
        "sorts",
        Any::from(vec![Any::from(std::collections::HashMap::from([
            ("field".to_owned(), Any::from("price")),
            ("descending".to_owned(), Any::Bool(true)),
        ]))]),
    );
    view.insert(&mut txn, MANUAL_ORDER, MapPrelim::default());
    txn.encode_update_v1()
}

/// One paragraph as the editor stores it.
fn blocks(line: &str) -> Vec<u8> {
    let attributes = |pairs: &[(&str, &str)]| {
        pairs
            .iter()
            .map(|(key, value)| ((*key).to_owned(), serde_json::json!(value)))
            .collect()
    };
    let paragraph = Node::Element {
        element: "paragraph".into(),
        attributes: attributes(&[]),
        children: vec![Node::Text {
            text: vec![Run {
                insert: line.into(),
                attributes: BTreeMap::new(),
            }],
        }],
    };
    let container = Node::Element {
        element: "blockContainer".into(),
        attributes: attributes(&[("id", "b1")]),
        children: vec![paragraph],
    };
    let group = Node::Element {
        element: "blockGroup".into(),
        attributes: attributes(&[]),
        children: vec![container],
    };
    content_update(&[group]).unwrap()
}

/// A workspace with a collection, a trashed and a formatted record, and blocks in a record.
fn filled() -> (tempfile::TempDir, Workspace, String, Vec<String>) {
    let (dir, workspace) = common::open();
    let tree = common::Tree::new();
    let id = workspace.create_doc(DocKind::Database).unwrap();
    workspace.save_updates(&id, vec![schema_update()]).unwrap();
    workspace.refresh_collection(&id).unwrap();
    common::save_tree(&workspace, tree.set_title(&id, "Einkauf"));
    common::add_page(&workspace, &tree, "Notizen", "Eine Seite");
    let rows = workspace
        .create_records(&id, vec!["Äpfel".into(), "Brot".into(), "Weg".into()])
        .unwrap();
    let ids: Vec<String> = rows.into_iter().map(|row| row.id).collect();
    let set = |at: usize, property: &str, value: Value| {
        workspace
            .set_record_value(&ids[at], property, Some(value))
            .unwrap();
    };
    set(
        0,
        "note",
        Value::RichText {
            v: "süß und 🍎, „frisch“".into(),
            marks: vec![TextMark {
                style: TextStyle::Bold,
                start: 0,
                end: 3,
            }],
        },
    );
    set(0, "price", Value::Number { v: 12.5 });
    set(0, "shop", Value::Select { v: "o1".into() });
    set(
        0,
        "tags",
        Value::MultiSelect {
            v: vec!["o1".into(), "o2".into()],
        },
    );
    set(
        0,
        "day",
        Value::Date {
            start: "2026-10-28T14:30:00+01:00".into(),
            end: Some("2026-10-29T09:00:00+01:00".into()),
            tz: Some("Europe/Berlin".into()),
        },
    );
    set(0, "done", Value::Checkbox { v: true });
    set(1, "note", Value::Text { v: "Korn".into() });
    workspace
        .save_updates(&ids[0], vec![blocks("Im Kühlregal")])
        .unwrap();
    workspace.trash_records(vec![ids[2].clone()], true).unwrap();
    (dir, workspace, id, ids)
}

/// What a person can see of a collection.
fn state(workspace: &Workspace, id: &str) -> (Vec<notiz_core::collection::RecordRow>, Vec<String>) {
    let mut rows = workspace.records(id, false).unwrap();
    rows.extend(workspace.records(id, true).unwrap());
    // Times of the last change belong to the moment of the import.
    for row in &mut rows {
        row.updated_at = 0;
    }
    let found = workspace.search("Kühlregal", 5).unwrap();
    (rows, found.into_iter().map(|hit| hit.title).collect())
}

fn archive_entries(path: &std::path::Path) -> BTreeMap<String, Vec<u8>> {
    let mut zip = zip::ZipArchive::new(std::fs::File::open(path).unwrap()).unwrap();
    (0..zip.len())
        .map(|at| {
            let mut entry = zip.by_index(at).unwrap();
            let mut bytes = Vec::new();
            entry.read_to_end(&mut bytes).unwrap();
            (entry.name().unwrap().into_owned(), bytes)
        })
        .collect()
}

#[test]
fn the_lossless_archive_brings_collections_and_records_back_exactly() {
    let (dir, workspace, id, ids) = filled();
    workspace.flush_search_index();
    let before = state(&workspace, &id);
    assert_eq!(before.1, ["Äpfel"]);

    let first = dir.path().join("eins.zip");
    let report = workspace.export_archive(&first).unwrap();
    assert_eq!(report.pages, 2);
    let entries = archive_entries(&first);
    assert!(entries.contains_key(&format!("collections/{id}.json")));
    for record in &ids {
        assert!(
            entries.contains_key(&format!("records/{record}.json")),
            "{record}"
        );
    }
    workspace.close().unwrap();

    let other = tempfile::tempdir().unwrap();
    let imported =
        Workspace::open(&other.path().join("ws"), &other.path().join("journal")).unwrap();
    let report = imported.import_archive(&first).unwrap();
    assert_eq!(report.pages, 2);
    imported.flush_search_index();

    // Every value, title, trash note and the formatting; found by the search as before.
    assert_eq!(state(&imported, &id), before);

    // Exporting again gives the same bytes (DS-T18), except for the program's own line, which is
    // the same here too.
    let second = other.path().join("zwei.zip");
    imported.export_archive(&second).unwrap();
    assert_eq!(archive_entries(&second), entries);

    // The schema, the views and the order by hand came along, readable as the frontend wrote them.
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&imported.load_state(&id).unwrap()).unwrap())
        .unwrap();
    let txn = doc.transact();
    let views = txn.get_map(VIEWS).unwrap();
    let Some(Out::YMap(view)) = views.get(&txn, "board") else {
        panic!("the view is gone");
    };
    assert_eq!(
        view.get(&txn, "name").unwrap().to_string(&txn),
        "Nach Laden"
    );
    drop(txn);
    imported.close().unwrap();
}

#[test]
fn large_numbers_stay_what_javascript_can_read() {
    // A time of day in the page tree and in records: as an integer in the update it would reach the
    // frontend as a BigInt, and `typeof createdAt === "number"` would no longer hold.
    let (dir, workspace, _id, ids) = filled();
    let path = dir.path().join("eins.zip");
    workspace.export_archive(&path).unwrap();
    workspace.close().unwrap();
    let other = tempfile::tempdir().unwrap();
    let imported =
        Workspace::open(&other.path().join("ws"), &other.path().join("journal")).unwrap();
    imported.import_archive(&path).unwrap();
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&imported.load_state(&ids[0]).unwrap()).unwrap())
        .unwrap();
    let txn = doc.transact();
    let record = txn.get_map("record").unwrap();
    let Some(Out::Any(Any::Number(yrs::any::Number::Float(_)))) = record.get(&txn, "createdAt")
    else {
        panic!("createdAt must be stored as a double");
    };
    drop(txn);
    imported.close().unwrap();
}

fn headers() -> CsvHeaders {
    CsvHeaders {
        title: "Titel".into(),
        created: "Erstellt".into(),
        changed: "Geändert".into(),
    }
}

#[test]
fn csv_shows_a_view_with_its_columns_and_order() {
    let (dir, workspace, id, _ids) = filled();
    let target = dir.path().join("sicht.csv");
    let query = ViewQuery {
        sorts: vec![Sort {
            field: notiz_core::collection::FIELD_TITLE.into(),
            descending: true,
        }],
        ..ViewQuery::default()
    };
    let fields: Vec<String> = ["note", "price", "shop", "tags", "day", "done"]
        .map(str::to_owned)
        .to_vec();
    let written = workspace
        .export_csv(&id, &query, &fields, &headers(), &target)
        .unwrap();
    assert_eq!(written, 2);
    let bytes = std::fs::read(&target).unwrap();
    assert!(
        bytes.starts_with(b"\xef\xbb\xbf"),
        "a byte order mark for spreadsheets"
    );
    let csv = csv::parse(&bytes);
    assert_eq!(
        csv.headers,
        [
            "Titel",
            "Name note",
            "Name price",
            "Name shop",
            "Name tags",
            "Name day",
            "Name done"
        ]
    );
    assert_eq!(csv.rows[0], ["Brot", "Korn", "", "", "", "", ""]);
    assert_eq!(
        csv.rows[1],
        [
            "Äpfel",
            "süß und 🍎, „frisch“",
            "12.5",
            "Markt",
            "Markt, Bäcker",
            "2026-10-28T14:30:00+01:00/2026-10-29T09:00:00+01:00",
            "true"
        ]
    );
    workspace.close().unwrap();
}

#[test]
fn csv_imports_all_or_nothing_and_keeps_what_does_not_fit() {
    let (_dir, workspace, id, _ids) = filled();
    let file = "Name,Preis,Laden,Listen,Tag,Fertig,Unwichtig\n\
                Kaffee,\"7,5\",bäcker,\"Markt, Bäcker\",28.10.2026,ja,x\n\
                Tee,viel,Kiosk,Niemand,irgendwann,vielleicht,y\n\
                ,,,,,,\n\
                Leer,,,,,,z\n";
    let parsed = csv::parse(file.as_bytes());
    let preview = csv::preview(&parsed);
    assert_eq!(preview.rows, 3);
    assert_eq!(preview.columns[1].samples, ["7,5", "viel"]);

    let mapping = |column: usize, field: &str| CsvMapping {
        column,
        field: field.into(),
    };
    let mappings = vec![
        mapping(0, notiz_core::collection::FIELD_TITLE),
        mapping(1, "price"),
        mapping(2, "shop"),
        mapping(3, "tags"),
        mapping(4, "day"),
        mapping(5, "done"),
    ];
    let before = workspace.records(&id, false).unwrap().len();
    let report = workspace
        .import_csv(&id, parsed.clone(), mappings.clone())
        .unwrap();
    assert_eq!(report.created.len(), 3);
    // viel, Kiosk, Niemand, irgendwann, vielleicht: kept as text.
    assert_eq!(report.kept_as_text, 5);

    let rows = workspace.records(&id, false).unwrap();
    assert_eq!(rows.len(), before + 3);
    let row = |title: &str| rows.iter().find(|row| row.title == title).unwrap();
    let coffee = row("Kaffee");
    assert_eq!(coffee.values["price"], Value::Number { v: 7.5 });
    assert_eq!(coffee.values["shop"], Value::Select { v: "o2".into() });
    assert_eq!(
        coffee.values["tags"],
        Value::MultiSelect {
            v: vec!["o1".into(), "o2".into()]
        }
    );
    assert_eq!(
        coffee.values["day"],
        Value::Date {
            start: "2026-10-28".into(),
            end: None,
            tz: None
        }
    );
    assert_eq!(coffee.values["done"], Value::Checkbox { v: true });
    // What does not fit is not lost: it shows as an old value.
    let tea = row("Tee");
    assert_eq!(
        tea.values["price"],
        Value::Raw {
            text: "viel".into()
        }
    );
    assert!(row("Leer").values.is_empty());

    // A mistake in the mapping changes nothing at all.
    let wrong = vec![mapping(0, "gibt-es-nicht")];
    assert!(workspace.import_csv(&id, parsed, wrong).is_err());
    assert_eq!(workspace.records(&id, false).unwrap().len(), before + 3);

    // Undo is the trash: the created records go there together.
    workspace.trash_records(report.created, true).unwrap();
    assert_eq!(workspace.records(&id, false).unwrap().len(), before);
    workspace.close().unwrap();
}

#[test]
fn what_csv_exports_it_imports_again() {
    let (dir, workspace, id, _ids) = filled();
    let target = dir.path().join("rund.csv");
    let fields: Vec<String> = ["note", "price", "shop", "tags", "day", "done"]
        .map(str::to_owned)
        .to_vec();
    workspace
        .export_csv(&id, &ViewQuery::default(), &fields, &headers(), &target)
        .unwrap();
    let parsed = csv::parse(&std::fs::read(&target).unwrap());
    let mappings = std::iter::once(notiz_core::collection::FIELD_TITLE.to_owned())
        .chain(fields.iter().cloned())
        .enumerate()
        .map(|(column, field)| CsvMapping { column, field })
        .collect();
    let report = workspace.import_csv(&id, parsed, mappings).unwrap();
    assert_eq!(report.kept_as_text, 0);
    let rows = workspace.records(&id, false).unwrap();
    let copy = rows.iter().find(|row| row.id == report.created[0]).unwrap();
    assert_eq!(copy.title, "Äpfel");
    assert_eq!(copy.values["price"], Value::Number { v: 12.5 });
    assert_eq!(copy.values["shop"], Value::Select { v: "o1".into() });
    assert_eq!(
        copy.values["tags"],
        Value::MultiSelect {
            v: vec!["o1".into(), "o2".into()]
        }
    );
    assert_eq!(
        copy.values["day"],
        Value::Date {
            start: "2026-10-28T14:30:00+01:00".into(),
            end: Some("2026-10-29T09:00:00+01:00".into()),
            tz: None
        }
    );
    workspace.close().unwrap();
}

#[test]
fn markdown_holds_a_collection_as_csv_and_its_records_as_pages() {
    let (dir, workspace, _id, _ids) = filled();
    let target = dir.path().join("md.zip");
    let report = workspace
        .export_markdown(
            &target,
            &MarkdownOptions {
                root: None,
                untitled: "Ohne Titel".into(),
                attachments_folder: "Anhänge".into(),
                collection_headers: headers(),
                done_tag: "erledigt".into(),
            },
        )
        .unwrap();
    // The page, the collection, and its two records in use.
    assert_eq!(report.pages, 4);
    let entries = archive_entries(&target);
    let text = |name: &str| String::from_utf8(entries[name].clone()).unwrap();
    assert!(text("Einkauf.csv").contains("Äpfel"));
    assert!(!text("Einkauf.csv").contains("Weg"), "the trash stays out");
    let apples = text("Einkauf/Äpfel.md");
    assert!(apples.starts_with("# Äpfel\n\n- Name"), "{apples}");
    assert!(apples.contains("Name shop: Markt"));
    assert!(apples.contains("Im Kühlregal"));
    assert!(entries.contains_key("Einkauf/Brot.md"));
    assert!(!entries.contains_key("Einkauf/Weg.md"));
    assert!(entries.contains_key("Notizen.md"));
    workspace.close().unwrap();
}
