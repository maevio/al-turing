//! Status properties (roadmap M34-2, DB-08, D-135, DS-T65): options in three fixed phases. A value is
//! the option, stored like a selection; sorting goes by phase, values survive closing and changing
//! the type, and a CSV round trip keeps them.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::collection::csv::{self, CsvHeaders, CsvMapping};
use notiz_core::collection::{Condition, FIELD_TITLE, Filter, PROPERTIES, Sort, Value, ViewQuery};
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, Map, MapPrelim, ReadTxn, Transact, Update};

mod common;

/// Options of the status: id, name, phase; the order is their place in the schema.
const OPTIONS: &[(&str, &str, &str)] = &[
    ("o1", "Offen", "todo"),
    ("o2", "In Arbeit", "doing"),
    ("o3", "Erledigt", "done"),
    // Later in the schema, but not begun: sorts with "Offen".
    ("o4", "Später", "todo"),
];

/// Writes the property `state` with the given type; the options stay the same whatever the type.
fn write_state(workspace: &Workspace, id: &str, kind: &str) {
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&workspace.load_state(id).unwrap()).unwrap())
        .unwrap();
    let before = doc.transact().state_vector();
    let map = doc.get_or_insert_map(PROPERTIES);
    {
        let mut txn = doc.transact_mut();
        let entry = map.insert(&mut txn, "state", MapPrelim::default());
        entry.insert(&mut txn, "name", "Stand");
        entry.insert(&mut txn, "type", kind);
        entry.insert(&mut txn, "sortKey", "a0");
        entry.insert(&mut txn, "deletedAt", Any::Null);
        let list = entry.insert(&mut txn, "options", MapPrelim::default());
        for (at, (option, name, phase)) in OPTIONS.iter().enumerate() {
            let item = list.insert(&mut txn, *option, MapPrelim::default());
            item.insert(&mut txn, "name", *name);
            item.insert(&mut txn, "sortKey", format!("a{at}"));
            item.insert(&mut txn, "phase", *phase);
            item.insert(&mut txn, "deletedAt", Any::Null);
        }
    }
    let update = doc.transact().encode_state_as_update_v1(&before);
    workspace.save_updates(id, vec![update]).unwrap();
    workspace.refresh_collection(id).unwrap();
}

fn titles(workspace: &Workspace, id: &str, query: &ViewQuery) -> Vec<String> {
    workspace
        .query_view(id, query, 0, 100)
        .unwrap()
        .rows
        .into_iter()
        .map(|row| row.title)
        .collect()
}

fn sorted(descending: bool) -> ViewQuery {
    ViewQuery {
        sorts: vec![Sort {
            field: "state".into(),
            descending,
        }],
        ..ViewQuery::default()
    }
}

fn filtered(condition: Condition) -> ViewQuery {
    ViewQuery {
        filters: vec![Filter {
            field: "state".into(),
            condition,
        }],
        ..ViewQuery::default()
    }
}

fn state_of(workspace: &Workspace, id: &str, title: &str) -> Option<Value> {
    workspace
        .records(id, false)
        .unwrap()
        .into_iter()
        .find(|row| row.title == title)
        .and_then(|row| row.values.get("state").cloned())
}

fn status(v: &str) -> Value {
    Value::Status { v: v.into() }
}

#[test]
fn status_values_sort_by_phase_filter_by_option_and_survive_closing() {
    let (dir, workspace) = common::open();
    let id = workspace.create_doc(DocKind::Database).unwrap();
    write_state(&workspace, &id, "status");
    let names = ["A", "B", "C", "D", "E"].map(str::to_owned).to_vec();
    let rows = workspace.create_records(&id, names).unwrap();
    for (row, option) in rows.iter().zip(["o3", "o1", "o2", "o4"]) {
        workspace
            .set_record_value(&row.id, "state", Some(status(option)))
            .unwrap();
    }

    // Not begun (in the order of the options), under way, done; empty values last either way.
    assert_eq!(
        titles(&workspace, &id, &sorted(false)),
        ["B", "D", "C", "A", "E"]
    );
    assert_eq!(
        titles(&workspace, &id, &sorted(true)),
        ["A", "C", "D", "B", "E"]
    );
    let done = |ids: &[&str]| ids.iter().map(|id| (*id).to_owned()).collect::<Vec<_>>();
    assert_eq!(
        titles(
            &workspace,
            &id,
            &filtered(Condition::AnyOption { ids: done(&["o3"]) })
        ),
        ["A"]
    );
    assert_eq!(
        titles(
            &workspace,
            &id,
            &filtered(Condition::NoOption { ids: done(&["o3"]) })
        ),
        ["B", "C", "D", "E"]
    );
    // A phase without options asks for no option at all: nothing matches, everything is "not".
    assert!(
        titles(
            &workspace,
            &id,
            &filtered(Condition::AnyOption { ids: Vec::new() })
        )
        .is_empty()
    );
    assert_eq!(
        titles(
            &workspace,
            &id,
            &filtered(Condition::NoOption { ids: Vec::new() })
        )
        .len(),
        5
    );

    workspace.close().unwrap();
    let workspace = Workspace::open(&dir.path().join("ws"), &dir.path().join("journal")).unwrap();
    assert_eq!(state_of(&workspace, &id, "A"), Some(status("o3")));
    assert_eq!(state_of(&workspace, &id, "E"), None);
    workspace.close().unwrap();
}

#[test]
fn a_status_keeps_its_values_through_changes_of_type() {
    let (_dir, workspace) = common::open();
    let id = workspace.create_doc(DocKind::Database).unwrap();
    write_state(&workspace, &id, "select");
    let rows = workspace
        .create_records(&id, vec!["Alt".into(), "Neu".into()])
        .unwrap();
    // Chosen while the property was a selection.
    workspace
        .set_record_value(&rows[0].id, "state", Some(Value::Select { v: "o3".into() }))
        .unwrap();

    write_state(&workspace, &id, "status");
    assert_eq!(state_of(&workspace, &id, "Alt"), Some(status("o3")));
    workspace
        .set_record_value(&rows[1].id, "state", Some(status("o2")))
        .unwrap();
    assert_eq!(titles(&workspace, &id, &sorted(false)), ["Neu", "Alt"]);

    // As a checkbox only "done" is checked; nothing is lost on the way back.
    let preview = workspace
        .type_change_preview(&id, "state", "checkbox")
        .unwrap();
    assert_eq!((preview.values, preview.not_convertible), (2, 0));
    write_state(&workspace, &id, "checkbox");
    assert_eq!(
        state_of(&workspace, &id, "Alt"),
        Some(Value::Checkbox { v: true })
    );
    assert_eq!(
        state_of(&workspace, &id, "Neu"),
        Some(Value::Checkbox { v: false })
    );
    write_state(&workspace, &id, "status");
    assert_eq!(state_of(&workspace, &id, "Alt"), Some(status("o3")));
    assert_eq!(state_of(&workspace, &id, "Neu"), Some(status("o2")));
    workspace.close().unwrap();
}

#[test]
fn a_checkbox_without_options_converts_to_the_default_phases() {
    let (_dir, workspace) = common::open();
    let id = workspace.create_doc(DocKind::Database).unwrap();
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&workspace.load_state(&id).unwrap()).unwrap())
        .unwrap();
    let before = doc.transact().state_vector();
    {
        let map = doc.get_or_insert_map(PROPERTIES);
        let mut txn = doc.transact_mut();
        let entry = map.insert(&mut txn, "state", MapPrelim::default());
        entry.insert(&mut txn, "name", "Fertig");
        entry.insert(&mut txn, "type", "checkbox");
        entry.insert(&mut txn, "sortKey", "a0");
        entry.insert(&mut txn, "deletedAt", Any::Null);
    }
    let update = doc.transact().encode_state_as_update_v1(&before);
    workspace.save_updates(&id, vec![update]).unwrap();
    workspace.refresh_collection(&id).unwrap();
    let rows = workspace.create_records(&id, vec!["Eins".into()]).unwrap();
    workspace
        .set_record_value(&rows[0].id, "state", Some(Value::Checkbox { v: true }))
        .unwrap();
    // The frontend adds one option per phase when there are none (status.ts).
    let preview = workspace
        .type_change_preview(&id, "state", "status")
        .unwrap();
    assert_eq!((preview.values, preview.not_convertible), (1, 0));
    assert!(preview.new_options.is_empty());
    workspace.close().unwrap();
}

#[test]
fn csv_writes_the_option_name_and_reads_it_back() {
    let (dir, workspace) = common::open();
    let id = workspace.create_doc(DocKind::Database).unwrap();
    write_state(&workspace, &id, "status");
    let rows = workspace.create_records(&id, vec!["Eins".into()]).unwrap();
    workspace
        .set_record_value(&rows[0].id, "state", Some(status("o2")))
        .unwrap();
    let target = dir.path().join("stand.csv");
    let headers = CsvHeaders {
        title: "Titel".into(),
        created: "Erstellt".into(),
        changed: "Geändert".into(),
    };
    let fields = vec!["state".to_owned()];
    workspace
        .export_csv(&id, &ViewQuery::default(), &fields, &headers, &target)
        .unwrap();
    let parsed = csv::parse(&std::fs::read(&target).unwrap());
    assert_eq!(parsed.rows[0], ["Eins", "In Arbeit"]);
    let mappings = vec![
        CsvMapping {
            column: 0,
            field: FIELD_TITLE.into(),
        },
        CsvMapping {
            column: 1,
            field: "state".into(),
        },
    ];
    let report = workspace.import_csv(&id, parsed, mappings).unwrap();
    assert_eq!(report.kept_as_text, 0);
    let copy = workspace
        .records(&id, false)
        .unwrap()
        .into_iter()
        .find(|row| row.id == report.created[0])
        .unwrap();
    assert_eq!(copy.values.get("state"), Some(&status("o2")));
    workspace.close().unwrap();
}
