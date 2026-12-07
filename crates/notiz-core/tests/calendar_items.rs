//! The calendar's data (M19-2, D-93): date values of all visible collections in a window, long
//! values reaching into it, and nothing from the trash or from deleted properties.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::collection::{PROPERTIES, Value, date_ms};
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, Map, MapPrelim, ReadTxn, Transact, Update};

mod common;

use common::{Tree, open, save_tree};

/// A collection in the tree with properties (id, type, deleted), written as the frontend does.
fn collection(
    workspace: &Workspace,
    tree: &Tree,
    title: &str,
    properties: &[(&str, &str, bool)],
) -> String {
    let id = workspace.create_doc(DocKind::Database).unwrap();
    save_tree(workspace, tree.set_title(&id, title));
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&workspace.load_state(&id).unwrap()).unwrap())
        .unwrap();
    let before = doc.transact().state_vector();
    let map = doc.get_or_insert_map(PROPERTIES);
    {
        let mut txn = doc.transact_mut();
        for (property, kind, deleted) in properties {
            let entry = map.insert(&mut txn, *property, MapPrelim::default());
            entry.insert(&mut txn, "name", *property);
            entry.insert(&mut txn, "type", *kind);
            entry.insert(&mut txn, "sortKey", "a0");
            entry.insert(
                &mut txn,
                "deletedAt",
                if *deleted { Any::from(1.0) } else { Any::Null },
            );
            entry.insert(&mut txn, "options", MapPrelim::default());
        }
    }
    let update = doc.transact().encode_state_as_update_v1(&before);
    workspace.save_updates(&id, vec![update]).unwrap();
    workspace.refresh_collection(&id).unwrap();
    id
}

fn record(
    workspace: &Workspace,
    collection: &str,
    title: &str,
    property: &str,
    start: &str,
    end: Option<&str>,
) -> String {
    let id = workspace
        .create_records(collection, vec![title.into()])
        .unwrap()[0]
        .id
        .clone();
    let value = Value::Date {
        start: start.into(),
        end: end.map(str::to_owned),
        tz: Some("Europe/Berlin".into()),
    };
    workspace
        .set_record_value(&id, property, Some(value))
        .unwrap();
    id
}

fn window(workspace: &Workspace, from: &str, days: f64) -> Vec<String> {
    let start = date_ms(from).unwrap();
    workspace
        .calendar_items(start, start + days * 86_400_000.0)
        .unwrap()
        .into_iter()
        .map(|item| {
            format!(
                "{} ({}, {})",
                item.title, item.collection_title, item.property_name
            )
        })
        .collect()
}

#[test]
fn shows_the_date_values_of_all_visible_collections_in_a_window() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let events = collection(
        &workspace,
        &tree,
        "Termine",
        &[("Zeit", "date", false), ("Ort", "text", false)],
    );
    let tasks = collection(
        &workspace,
        &tree,
        "Aufgaben",
        &[("Fällig", "date", false), ("Alt", "date", true)],
    );
    record(
        &workspace,
        &events,
        "Zahnarzt",
        "Zeit",
        "2026-11-10T09:30:00+01:00",
        Some("2026-11-10T10:30:00+01:00"),
    );
    record(
        &workspace,
        &events,
        "Urlaub",
        "Zeit",
        "2026-11-01",
        Some("2026-11-12"),
    );
    record(&workspace, &events, "Später", "Zeit", "2026-12-01", None);
    record(&workspace, &tasks, "Steuer", "Fällig", "2026-11-14", None);
    // A value of a deleted property and one of a record in the trash do not show.
    record(&workspace, &tasks, "Gelöscht", "Alt", "2026-11-11", None);
    let gone = record(
        &workspace,
        &tasks,
        "Weggeworfen",
        "Fällig",
        "2026-11-12",
        None,
    );
    workspace.trash_records(vec![gone], true).unwrap();

    assert_eq!(
        window(&workspace, "2026-11-09", 7.0),
        vec![
            "Urlaub (Termine, Zeit)",
            "Zahnarzt (Termine, Zeit)",
            "Steuer (Aufgaben, Fällig)",
        ]
    );
    // A whole day lasts until midnight: the window starting the day after the holiday misses it.
    assert!(
        !window(&workspace, "2026-11-13", 1.0)
            .iter()
            .any(|item| item.starts_with("Urlaub"))
    );

    // A collection in the trash takes its dates along.
    save_tree(&workspace, tree.trash(&tasks));
    assert_eq!(
        window(&workspace, "2026-11-09", 7.0),
        vec!["Urlaub (Termine, Zeit)", "Zahnarzt (Termine, Zeit)"]
    );
    workspace.close().unwrap();
}
