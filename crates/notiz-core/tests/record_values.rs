//! Property values of records (roadmap M7-3, DB-04…11, DB-33; docs/DATABASES.md §4,
//! §7, D-71): every type survives a restart, edits of two devices merge, a change of a property's
//! type never loses a value, and the projection follows the documents (DS-T26).

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::collection::{PROPERTIES, RECORD, TextMark, TextStyle, VALUE_ITEMS, VALUES, Value};
use notiz_core::update_log::DocKind;
use notiz_core::workspace::{DATABASE_FILE, Workspace};
use rusqlite::Connection;
use yrs::types::text::TextPrelim;
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, Map, MapPrelim, Out, ReadTxn, StateVector, Text, Transact, Update};

mod common;

/// Options of a select property: (id, name).
type Options<'a> = &'a [(&'a str, &'a str)];

/// Writes (or overwrites) the type and options of properties, as the frontend does.
fn write_schema(workspace: &Workspace, id: &str, properties: &[(&str, &str, Options)]) {
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&workspace.load_state(id).unwrap()).unwrap())
        .unwrap();
    let before = doc.transact().state_vector();
    let map = doc.get_or_insert_map(PROPERTIES);
    {
        let mut txn = doc.transact_mut();
        for (property, kind, options) in properties {
            let entry = map.insert(&mut txn, *property, MapPrelim::default());
            entry.insert(&mut txn, "name", *property);
            entry.insert(&mut txn, "type", *kind);
            entry.insert(&mut txn, "sortKey", "a0");
            entry.insert(&mut txn, "deletedAt", Any::Null);
            let list = entry.insert(&mut txn, "options", MapPrelim::default());
            for (at, (option, name)) in options.iter().enumerate() {
                let item = list.insert(&mut txn, *option, MapPrelim::default());
                item.insert(&mut txn, "name", *name);
                item.insert(&mut txn, "sortKey", format!("a{at}"));
            }
        }
    }
    let update = doc.transact().encode_state_as_update_v1(&before);
    workspace.save_updates(id, vec![update]).unwrap();
    workspace.refresh_collection(id).unwrap();
}

fn collection(workspace: &Workspace, properties: &[(&str, &str, Options)]) -> String {
    let id = workspace.create_doc(DocKind::Database).unwrap();
    write_schema(workspace, &id, properties);
    id
}

fn new_record(workspace: &Workspace, collection: &str, title: &str) -> String {
    workspace
        .create_records(collection, vec![title.into()])
        .unwrap()[0]
        .id
        .clone()
}

fn value_of(
    workspace: &Workspace,
    collection: &str,
    record: &str,
    property: &str,
) -> Option<Value> {
    workspace
        .records(collection, false)
        .unwrap()
        .into_iter()
        .find(|row| row.id == record)?
        .values
        .remove(property)
}

fn text(v: &str) -> Value {
    Value::Text { v: v.into() }
}

fn load_replica(workspace: &Workspace, id: &str) -> Doc {
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&workspace.load_state(id).unwrap()).unwrap())
        .unwrap();
    doc
}

fn changes_since(doc: &Doc, before: &StateVector) -> Vec<u8> {
    doc.transact().encode_state_as_update_v1(before)
}

#[test]
fn every_type_is_stored_shown_and_survives_a_restart() {
    let (dir, workspace) = common::open();
    let options: Options = &[("o1", "Markt"), ("o2", "Bäcker")];
    let id = collection(
        &workspace,
        &[
            ("text", "text", &[]),
            ("number", "number", &[]),
            ("select", "select", options),
            ("tags", "multiSelect", options),
            ("day", "date", &[]),
            ("moment", "date", &[]),
            ("done", "checkbox", &[]),
            ("site", "url", &[]),
            ("mail", "email", &[]),
            ("call", "phone", &[]),
        ],
    );
    let record = new_record(&workspace, &id, "Einkauf");
    let expected = [
        ("text", text("Grüße – 你好")),
        ("number", Value::Number { v: 12.5 }),
        ("select", Value::Select { v: "o1".into() }),
        (
            "tags",
            Value::MultiSelect {
                v: vec!["o1".into(), "o2".into()],
            },
        ),
        (
            "day",
            Value::Date {
                start: "2026-10-28".into(),
                end: Some("2026-10-30".into()),
                tz: None,
            },
        ),
        (
            "moment",
            Value::Date {
                start: "2026-10-28T14:30:00+01:00".into(),
                end: None,
                tz: Some("Europe/Berlin".into()),
            },
        ),
        ("done", Value::Checkbox { v: true }),
        (
            "site",
            Value::Url {
                v: "example.com/laden".into(),
            },
        ),
        (
            "mail",
            Value::Email {
                v: "laden@example.com".into(),
            },
        ),
        (
            "call",
            Value::Phone {
                v: "+49 30 1234567".into(),
            },
        ),
    ];
    for (property, value) in &expected {
        let previous = workspace
            .set_record_value(&record, property, Some(value.clone()))
            .unwrap();
        assert_eq!(previous, None);
    }
    let check = |workspace: &Workspace| {
        for (property, value) in &expected {
            assert_eq!(
                value_of(workspace, &id, &record, property).as_ref(),
                Some(value),
                "{property}"
            );
        }
    };
    check(&workspace);
    workspace.close().unwrap();
    let reopened = Workspace::open(&dir.path().join("ws"), &dir.path().join("journal")).unwrap();
    check(&reopened);

    // The projection the views will sort and filter by.
    let conn = Connection::open(reopened.dir().join(DATABASE_FILE)).unwrap();
    let row = |property: &str| -> (String, Option<f64>, Option<String>) {
        conn.query_row(
            "SELECT kind, num, txt FROM record_value WHERE record_id = ?1 AND property_id = ?2",
            [record.as_str(), property],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .unwrap()
    };
    assert_eq!(row("number"), ("number".into(), Some(12.5), None));
    assert_eq!(row("select"), ("select".into(), None, Some("o1".into())));
    assert_eq!(row("done"), ("checkbox".into(), Some(1.0), None));
    // Addresses and phone numbers sort and filter by their text.
    assert_eq!(
        row("site"),
        ("url".into(), None, Some("example.com/laden".into()))
    );
    assert_eq!(
        row("mail"),
        ("email".into(), None, Some("laden@example.com".into()))
    );
    assert_eq!(
        row("call"),
        ("phone".into(), None, Some("+49 30 1234567".into()))
    );
    assert_eq!(
        row("day"),
        (
            "date".into(),
            Some(1_793_145_600_000.0),
            Some("2026-10-28".into())
        )
    );
    let items: Vec<String> = conn
        .prepare("SELECT item FROM record_item WHERE record_id = ?1 ORDER BY item")
        .unwrap()
        .query_map([record.as_str()], |row| row.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    assert_eq!(items, vec!["o1", "o2"]);
    reopened.close().unwrap();
}

#[test]
fn clearing_removes_a_value_and_returns_the_one_before() {
    let (_dir, workspace) = common::open();
    let id = collection(
        &workspace,
        &[
            ("text", "text", &[]),
            ("tags", "multiSelect", &[("o1", "A")]),
        ],
    );
    let record = new_record(&workspace, &id, "Eins");
    workspace
        .set_record_value(&record, "text", Some(text("alt")))
        .unwrap();
    workspace
        .set_record_value(
            &record,
            "tags",
            Some(Value::MultiSelect {
                v: vec!["o1".into()],
            }),
        )
        .unwrap();

    let previous = workspace.set_record_value(&record, "text", None).unwrap();
    assert_eq!(previous, Some(text("alt")));
    // An empty value counts as cleared; nothing empty stays in the document (§4).
    workspace
        .set_record_value(&record, "tags", Some(Value::MultiSelect { v: Vec::new() }))
        .unwrap();
    assert_eq!(value_of(&workspace, &id, &record, "text"), None);
    assert_eq!(value_of(&workspace, &id, &record, "tags"), None);
    let doc = load_replica(&workspace, &record);
    let txn = doc.transact();
    assert_eq!(txn.get_map(VALUES).unwrap().len(&txn), 0);
    assert_eq!(txn.get_map(VALUE_ITEMS).unwrap().len(&txn), 0);
    drop(txn);

    // An unknown record is an error, and an old value cannot be written back as such.
    assert!(
        workspace
            .set_record_value("nope", "text", Some(text("x")))
            .is_err()
    );
    let raw = Value::Raw { text: "x".into() };
    assert!(
        workspace
            .set_record_value(&record, "text", Some(raw))
            .is_err()
    );
    assert!(
        workspace
            .set_record_value(&record, "n", Some(Value::Number { v: f64::NAN }))
            .is_err()
    );
    workspace.close().unwrap();
}

#[test]
fn text_values_change_only_what_differs_and_merge_with_another_device() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[("note", "text", &[])]);
    let record = new_record(&workspace, &id, "Eins");
    workspace
        .set_record_value(&record, "note", Some(text("Einkauf")))
        .unwrap();

    let other = load_replica(&workspace, &record);
    let before = other.transact().state_vector();
    {
        let mut txn = other.transact_mut();
        let Some(Out::YText(note)) = txn.get_map(VALUES).unwrap().get(&txn, "note") else {
            panic!("no text value");
        };
        note.insert(&mut txn, 0, "Großer ");
    }
    let theirs = changes_since(&other, &before);

    workspace
        .set_record_value(&record, "note", Some(text("Einkaufsliste")))
        .unwrap();
    workspace.save_updates(&record, vec![theirs]).unwrap();
    workspace.flush_search_index();
    assert_eq!(
        value_of(&workspace, &id, &record, "note"),
        Some(text("Großer Einkaufsliste"))
    );
    workspace.close().unwrap();
}

#[test]
fn sets_merge_and_adding_wins_over_removing() {
    let (_dir, workspace) = common::open();
    let options: Options = &[("o1", "A"), ("o2", "B"), ("o3", "C"), ("o4", "D")];
    let id = collection(&workspace, &[("tags", "multiSelect", options)]);
    let record = new_record(&workspace, &id, "Eins");
    let set = |ids: &[&str]| Value::MultiSelect {
        v: ids.iter().map(|id| (*id).to_owned()).collect(),
    };
    workspace
        .set_record_value(&record, "tags", Some(set(&["o1", "o2"])))
        .unwrap();

    // The other device adds o3 and adds o1 again (it does not know that it is being removed here).
    let other = load_replica(&workspace, &record);
    let before = other.transact().state_vector();
    {
        let mut txn = other.transact_mut();
        let items = txn.get_map(VALUE_ITEMS).unwrap();
        items.insert(&mut txn, "tags/o3", true);
        items.insert(&mut txn, "tags/o1", true);
    }
    let theirs = changes_since(&other, &before);

    // Here: o1 removed, o4 added.
    workspace
        .set_record_value(&record, "tags", Some(set(&["o2", "o4"])))
        .unwrap();
    workspace.save_updates(&record, vec![theirs]).unwrap();
    workspace.flush_search_index();
    assert_eq!(
        value_of(&workspace, &id, &record, "tags"),
        Some(set(&["o1", "o2", "o3", "o4"]))
    );
    workspace.close().unwrap();
}

#[test]
fn the_first_items_of_two_devices_both_stay() {
    let (_dir, workspace) = common::open();
    let options: Options = &[("o1", "A"), ("o2", "B")];
    let id = collection(&workspace, &[("tags", "multiSelect", options)]);
    let record = new_record(&workspace, &id, "Eins");

    // Neither device has a value for this property yet when both add one.
    let other = load_replica(&workspace, &record);
    let before = other.transact().state_vector();
    {
        let items = other.get_or_insert_map(VALUE_ITEMS);
        let mut txn = other.transact_mut();
        items.insert(&mut txn, "tags/o2", true);
    }
    let theirs = changes_since(&other, &before);
    workspace
        .set_record_value(
            &record,
            "tags",
            Some(Value::MultiSelect {
                v: vec!["o1".into()],
            }),
        )
        .unwrap();
    workspace.save_updates(&record, vec![theirs]).unwrap();
    workspace.flush_search_index();
    assert_eq!(
        value_of(&workspace, &id, &record, "tags"),
        Some(Value::MultiSelect {
            v: vec!["o1".into(), "o2".into()]
        })
    );
    workspace.close().unwrap();
}

#[test]
fn a_new_type_replaces_what_was_stored_in_the_old_one() {
    let (_dir, workspace) = common::open();
    let options: Options = &[("o1", "A"), ("o2", "B")];
    let id = collection(&workspace, &[("tags", "multiSelect", options)]);
    let record = new_record(&workspace, &id, "Eins");
    let set = Value::MultiSelect {
        v: vec!["o1".into(), "o2".into()],
    };
    workspace
        .set_record_value(&record, "tags", Some(set.clone()))
        .unwrap();

    write_schema(&workspace, &id, &[("tags", "text", options)]);
    let previous = workspace
        .set_record_value(&record, "tags", Some(text("frei")))
        .unwrap();
    assert_eq!(previous, Some(set));
    assert_eq!(
        value_of(&workspace, &id, &record, "tags"),
        Some(text("frei"))
    );

    write_schema(&workspace, &id, &[("tags", "multiSelect", options)]);
    let previous = workspace
        .set_record_value(
            &record,
            "tags",
            Some(Value::MultiSelect {
                v: vec!["o2".into()],
            }),
        )
        .unwrap();
    assert_eq!(previous, Some(text("frei")));
    assert_eq!(
        value_of(&workspace, &id, &record, "tags"),
        Some(Value::MultiSelect {
            v: vec!["o2".into()]
        })
    );
    let doc = load_replica(&workspace, &record);
    let txn = doc.transact();
    assert_eq!(txn.get_map(VALUES).unwrap().len(&txn), 0);
    drop(txn);
    workspace.close().unwrap();
}

#[test]
fn a_type_change_never_rewrites_or_loses_a_value() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[("price", "text", &[])]);
    let good = new_record(&workspace, &id, "Gut");
    let bad = new_record(&workspace, &id, "Schlecht");
    workspace
        .set_record_value(&good, "price", Some(text("12,5")))
        .unwrap();
    workspace
        .set_record_value(&bad, "price", Some(text("zwölf")))
        .unwrap();
    let state_before = workspace.load_state(&bad).unwrap();

    // The preview says what would happen, without changing anything.
    let preview = workspace
        .type_change_preview(&id, "price", "number")
        .unwrap();
    assert_eq!(preview.values, 2);
    assert_eq!(preview.not_convertible, 1);
    assert_eq!(preview.examples, vec!["zwölf"]);

    write_schema(&workspace, &id, &[("price", "number", &[])]);
    assert_eq!(
        value_of(&workspace, &id, &good, "price"),
        Some(Value::Number { v: 12.5 })
    );
    assert_eq!(
        value_of(&workspace, &id, &bad, "price"),
        Some(Value::Raw {
            text: "zwölf".into()
        })
    );
    // The record documents were not touched at all.
    assert_eq!(workspace.load_state(&bad).unwrap(), state_before);

    // Changing back brings every value back as it was.
    write_schema(&workspace, &id, &[("price", "text", &[])]);
    assert_eq!(
        value_of(&workspace, &id, &good, "price"),
        Some(text("12,5"))
    );
    assert_eq!(
        value_of(&workspace, &id, &bad, "price"),
        Some(text("zwölf"))
    );

    // Only an edit stores a value in the new type.
    write_schema(&workspace, &id, &[("price", "number", &[])]);
    workspace
        .set_record_value(&bad, "price", Some(Value::Number { v: 12.0 }))
        .unwrap();
    write_schema(&workspace, &id, &[("price", "text", &[])]);
    assert_eq!(value_of(&workspace, &id, &bad, "price"), Some(text("12")));
    workspace.close().unwrap();
}

#[test]
fn texts_become_options_in_the_preview() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[("shop", "text", &[("o1", "Markt")])]);
    let shops = ["markt", "Bäcker", "BÄCKER", "Markt, Kiosk"];
    let titles = shops.iter().map(|_| "Eintrag".to_owned()).collect();
    let rows = workspace.create_records(&id, titles).unwrap();
    for (row, shop) in rows.iter().zip(shops) {
        workspace
            .set_record_value(&row.id, "shop", Some(text(shop)))
            .unwrap();
    }
    let select = workspace
        .type_change_preview(&id, "shop", "select")
        .unwrap();
    assert_eq!(select.new_options, vec!["Bäcker", "Markt, Kiosk"]);
    assert_eq!(select.not_convertible, 0);
    let tags = workspace
        .type_change_preview(&id, "shop", "multiSelect")
        .unwrap();
    assert_eq!(tags.new_options, vec!["Bäcker", "Kiosk"]);
    assert_eq!(tags.not_convertible, 0);
    workspace.close().unwrap();
}

#[test]
fn options_show_as_text_when_the_property_becomes_text() {
    let (_dir, workspace) = common::open();
    let options: Options = &[("o1", "Markt"), ("o2", "Bäcker")];
    let id = collection(
        &workspace,
        &[
            ("shop", "select", options),
            ("tags", "multiSelect", options),
        ],
    );
    let record = new_record(&workspace, &id, "Eins");
    workspace
        .set_record_value(&record, "shop", Some(Value::Select { v: "o2".into() }))
        .unwrap();
    workspace
        .set_record_value(
            &record,
            "tags",
            Some(Value::MultiSelect {
                v: vec!["o1".into(), "o2".into()],
            }),
        )
        .unwrap();
    write_schema(
        &workspace,
        &id,
        &[("shop", "text", options), ("tags", "text", options)],
    );
    assert_eq!(
        value_of(&workspace, &id, &record, "shop"),
        Some(text("Bäcker"))
    );
    assert_eq!(
        value_of(&workspace, &id, &record, "tags"),
        Some(text("Markt, Bäcker"))
    );
    write_schema(
        &workspace,
        &id,
        &[
            ("shop", "multiSelect", options),
            ("tags", "select", options),
        ],
    );
    assert_eq!(
        value_of(&workspace, &id, &record, "shop"),
        Some(Value::MultiSelect {
            v: vec!["o2".into()]
        })
    );
    assert_eq!(
        value_of(&workspace, &id, &record, "tags"),
        Some(Value::Select { v: "o1".into() })
    );
    workspace.close().unwrap();
}

#[test]
fn value_projections_are_rebuilt_from_the_documents() {
    let (_dir, workspace) = common::open();
    let id = collection(
        &workspace,
        &[
            ("n", "number", &[]),
            ("tags", "multiSelect", &[("o1", "A")]),
        ],
    );
    let record = new_record(&workspace, &id, "Eins");
    workspace
        .set_record_value(&record, "n", Some(Value::Number { v: 3.0 }))
        .unwrap();
    workspace
        .set_record_value(
            &record,
            "tags",
            Some(Value::MultiSelect {
                v: vec!["o1".into()],
            }),
        )
        .unwrap();
    workspace.flush_search_index();
    let before = workspace.records(&id, false).unwrap();
    {
        let conn = Connection::open(workspace.dir().join(DATABASE_FILE)).unwrap();
        conn.execute_batch("DELETE FROM record_value; DELETE FROM record_item;")
            .unwrap();
    }
    assert!(workspace.records(&id, false).unwrap()[0].values.is_empty());
    workspace.rebuild_collections().unwrap();
    assert_eq!(workspace.records(&id, false).unwrap(), before);
    let conn = Connection::open(workspace.dir().join(DATABASE_FILE)).unwrap();
    let items: i64 = conn
        .query_row("SELECT count(*) FROM record_item", [], |row| row.get(0))
        .unwrap();
    assert_eq!(items, 1);
    drop(conn);
    workspace.close().unwrap();
}

#[test]
fn values_written_by_a_plain_update_are_projected_by_the_indexer() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[("n", "number", &[]), ("note", "text", &[])]);
    // A record merged from elsewhere, its values next to its title.
    let record = workspace.create_doc(DocKind::Page).unwrap();
    let doc = Doc::new();
    let map = doc.get_or_insert_map(RECORD);
    let values = doc.get_or_insert_map(VALUES);
    let update = {
        let mut txn = doc.transact_mut();
        map.insert(&mut txn, "collectionId", id.as_str());
        map.insert(&mut txn, "title", TextPrelim::new("Von woanders"));
        map.insert(&mut txn, "createdAt", Any::from(1_700_000_000_000_f64));
        map.insert(&mut txn, "trashedAt", Any::Null);
        values.insert(&mut txn, "note", TextPrelim::new("Hallo"));
        values.insert(
            &mut txn,
            "n",
            Any::from(std::collections::HashMap::from([
                ("t".to_owned(), Any::from("number")),
                ("v".to_owned(), Any::from(7_f64)),
            ])),
        );
        // A value from a later version of the app: left alone, nothing breaks.
        values.insert(
            &mut txn,
            "future",
            Any::from(std::collections::HashMap::from([(
                "t".to_owned(),
                Any::from("hologram"),
            )])),
        );
        txn.encode_update_v1()
    };
    workspace.save_updates(&record, vec![update]).unwrap();
    workspace.flush_search_index();
    assert_eq!(
        value_of(&workspace, &id, &record, "n"),
        Some(Value::Number { v: 7.0 })
    );
    assert_eq!(
        value_of(&workspace, &id, &record, "note"),
        Some(text("Hallo"))
    );
    assert_eq!(value_of(&workspace, &id, &record, "future"), None);

    // Writing another value keeps the unknown one in the document.
    workspace
        .set_record_value(&record, "n", Some(Value::Number { v: 8.0 }))
        .unwrap();
    let replica = load_replica(&workspace, &record);
    let txn = replica.transact();
    assert!(txn.get_map(VALUES).unwrap().get(&txn, "future").is_some());
    drop(txn);
    workspace.close().unwrap();
}

#[test]
fn sort_columns_follow_a_type_change() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[("price", "text", &[])]);
    let record = new_record(&workspace, &id, "Eins");
    workspace
        .set_record_value(&record, "price", Some(text("12,5")))
        .unwrap();
    let columns = |workspace: &Workspace| -> (String, Option<f64>, Option<String>) {
        let conn = Connection::open(workspace.dir().join(DATABASE_FILE)).unwrap();
        conn.query_row(
            "SELECT kind, num, txt FROM record_value WHERE record_id = ?1",
            [record.as_str()],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .unwrap()
    };
    assert_eq!(
        columns(&workspace),
        ("text".into(), None, Some("12,5".into()))
    );
    // The value stays a text in the document; views sort it as the number it shows.
    write_schema(&workspace, &id, &[("price", "number", &[])]);
    assert_eq!(columns(&workspace), ("text".into(), Some(12.5), None));
    write_schema(&workspace, &id, &[("price", "text", &[])]);
    assert_eq!(
        columns(&workspace),
        ("text".into(), None, Some("12,5".into()))
    );
    workspace.close().unwrap();
}

fn mark(style: TextStyle, start: usize, end: usize) -> TextMark {
    TextMark { style, start, end }
}

#[test]
fn text_values_keep_their_formatting() {
    let (dir, workspace) = common::open();
    let id = collection(&workspace, &[("note", "text", &[]), ("n", "number", &[])]);
    let record = new_record(&workspace, &id, "Eins");
    // Positions count like the frontend's strings: the 🍎 takes two.
    let formatted = Value::RichText {
        v: "Ein 🍎 ist süß".into(),
        marks: vec![
            mark(TextStyle::Bold, 0, 3),
            mark(TextStyle::Bold, 7, 10),
            mark(TextStyle::Italic, 4, 6),
        ],
    };
    workspace
        .set_record_value(&record, "note", Some(formatted.clone()))
        .unwrap();
    assert_eq!(
        value_of(&workspace, &id, &record, "note"),
        Some(formatted.clone())
    );
    workspace.close().unwrap();
    let workspace = Workspace::open(&dir.path().join("ws"), &dir.path().join("journal")).unwrap();
    assert_eq!(value_of(&workspace, &id, &record, "note"), Some(formatted));

    // A plain edit changes the text and keeps the formatting of the rest.
    workspace
        .set_record_value(&record, "note", Some(text("Ein 🍎 ist sehr süß")))
        .unwrap();
    let Some(Value::RichText { v, marks }) = value_of(&workspace, &id, &record, "note") else {
        panic!("the formatting is gone");
    };
    assert_eq!(v, "Ein 🍎 ist sehr süß");
    assert!(marks.contains(&mark(TextStyle::Bold, 0, 3)));
    assert!(marks.contains(&mark(TextStyle::Italic, 4, 6)));

    // Sent with its formatting, that is what it becomes; without any, the text is plain again.
    let only_bold = Value::RichText {
        v: "Ein 🍎".into(),
        marks: vec![mark(TextStyle::Bold, 4, 6)],
    };
    workspace
        .set_record_value(&record, "note", Some(only_bold.clone()))
        .unwrap();
    assert_eq!(value_of(&workspace, &id, &record, "note"), Some(only_bold));
    workspace
        .set_record_value(
            &record,
            "note",
            Some(Value::RichText {
                v: "Ein 🍎".into(),
                marks: Vec::new(),
            }),
        )
        .unwrap();
    assert_eq!(
        value_of(&workspace, &id, &record, "note"),
        Some(text("Ein 🍎"))
    );
    workspace.close().unwrap();
}

#[test]
fn formatting_merges_with_another_device_and_means_nothing_to_other_types() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[("note", "text", &[])]);
    let record = new_record(&workspace, &id, "Eins");
    workspace
        .set_record_value(&record, "note", Some(text("zwölf Äpfel")))
        .unwrap();

    // The other device adds a word at the start while the rest gets formatted here.
    let other = load_replica(&workspace, &record);
    let before = other.transact().state_vector();
    {
        let mut txn = other.transact_mut();
        let Some(Out::YText(note)) = txn.get_map(VALUES).unwrap().get(&txn, "note") else {
            panic!("no text value");
        };
        note.insert(&mut txn, 0, "Etwa ");
    }
    let theirs = changes_since(&other, &before);
    workspace
        .set_record_value(
            &record,
            "note",
            Some(Value::RichText {
                v: "zwölf Äpfel".into(),
                marks: vec![mark(TextStyle::Bold, 0, 5)],
            }),
        )
        .unwrap();
    workspace.save_updates(&record, vec![theirs]).unwrap();
    workspace.flush_search_index();
    // Both are kept. Whether the word typed at the very edge of the stretch joins it is up to the
    // merge (the same on all devices); the stretch itself stays on "zwölf".
    let Some(Value::RichText { v, marks }) = value_of(&workspace, &id, &record, "note") else {
        panic!("the formatting is gone");
    };
    assert_eq!(v, "Etwa zwölf Äpfel");
    assert_eq!(marks.len(), 1);
    assert_eq!(marks[0].style, TextStyle::Bold);
    assert!(marks[0].start <= 5);
    assert_eq!(marks[0].end, 10);

    // As another type, only the text counts; back again, the formatting is there.
    write_schema(&workspace, &id, &[("note", "number", &[])]);
    assert_eq!(
        value_of(&workspace, &id, &record, "note"),
        Some(Value::Raw {
            text: "Etwa zwölf Äpfel".into()
        })
    );
    write_schema(&workspace, &id, &[("note", "text", &[])]);
    assert!(matches!(
        value_of(&workspace, &id, &record, "note"),
        Some(Value::RichText { .. })
    ));
    workspace.close().unwrap();
}

#[test]
fn records_projected_before_their_schema_are_put_right_when_it_arrives() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[("price", "text", &[]), ("n", "number", &[])]);
    let record = new_record(&workspace, &id, "Eins");
    workspace
        .set_record_value(&record, "price", Some(text("12,5")))
        .unwrap();
    write_schema(&workspace, &id, &[("price", "number", &[])]);

    // As after a rescue: the record is read while the collection's schema is not known yet.
    let columns = || -> Option<f64> {
        let conn = Connection::open(workspace.dir().join(DATABASE_FILE)).unwrap();
        conn.query_row(
            "SELECT num FROM record_value WHERE record_id = ?1 AND property_id = 'price'",
            [record.as_str()],
            |row| row.get(0),
        )
        .unwrap()
    };
    {
        let conn = Connection::open(workspace.dir().join(DATABASE_FILE)).unwrap();
        conn.execute("DELETE FROM collection_property", []).unwrap();
    }
    workspace
        .set_record_value(&record, "n", Some(Value::Number { v: 1.0 }))
        .unwrap();
    assert_eq!(columns(), None);

    workspace.refresh_collection(&id).unwrap();
    assert_eq!(columns(), Some(12.5));
    workspace.close().unwrap();
}
