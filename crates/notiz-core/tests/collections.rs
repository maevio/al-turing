//! Collections and records (roadmap M7-2, DB-01, DB-02, DB-13, DB-33; docs/DATABASES.md, D-69):
//! documents as the truth, projections derived from them, titles that merge character by
//! character, the trash, and rebuilding the projections.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::collection::{PROPERTIES, RECORD};
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use rusqlite::Connection;
use yrs::types::text::TextPrelim;
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, GetString, Map, MapPrelim, Out, ReadTxn, Text, Transact, Update};

mod common;

/// A collection document with properties, as the frontend writes it.
fn collection(workspace: &Workspace, properties: &[(&str, &str, &str, &str)]) -> String {
    let id = workspace.create_doc(DocKind::Database).unwrap();
    let doc = Doc::new();
    let map = doc.get_or_insert_map(PROPERTIES);
    let update = {
        let mut txn = doc.transact_mut();
        for (property, name, kind, sort_key) in properties {
            map.insert(
                &mut txn,
                *property,
                MapPrelim::from([
                    ("name".to_owned(), Any::from(*name)),
                    ("type".to_owned(), Any::from(*kind)),
                    ("sortKey".to_owned(), Any::from(*sort_key)),
                    ("deletedAt".to_owned(), Any::Null),
                ]),
            );
        }
        txn.encode_update_v1()
    };
    workspace.save_updates(&id, vec![update]).unwrap();
    id
}

fn projected_properties(workspace: &Workspace, collection: &str) -> Vec<(String, String, String)> {
    let conn = common::reader(workspace);
    let mut statement = conn
        .prepare(
            "SELECT property_id, name, type FROM collection_property
             WHERE collection_id = ?1 ORDER BY sort_key",
        )
        .unwrap();
    statement
        .query_map([collection], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
}

fn titles(workspace: &Workspace, collection: &str) -> Vec<String> {
    workspace
        .records(collection, false)
        .unwrap()
        .into_iter()
        .map(|row| row.title)
        .collect()
}

fn stored_title(workspace: &Workspace, record: &str) -> String {
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&workspace.load_state(record).unwrap()).unwrap())
        .unwrap();
    let txn = doc.transact();
    match txn.get_map(RECORD).unwrap().get(&txn, "title") {
        Some(Out::YText(text)) => text.get_string(&txn),
        other => panic!("title is {other:?}"),
    }
}

#[test]
fn the_schema_of_a_collection_is_projected() {
    let (_dir, workspace) = common::open();
    let id = collection(
        &workspace,
        &[
            ("p-preis", "Preis", "number", "a1"),
            ("p-name", "Laden", "text", "a0"),
        ],
    );
    workspace.flush_search_index();
    assert_eq!(
        projected_properties(&workspace, &id),
        vec![
            ("p-name".to_owned(), "Laden".to_owned(), "text".to_owned()),
            (
                "p-preis".to_owned(),
                "Preis".to_owned(),
                "number".to_owned()
            ),
        ]
    );
    workspace.close().unwrap();
}

#[test]
fn records_are_pages_of_their_own_with_title_and_dates() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[]);
    let rows = workspace
        .create_records(&id, vec!["Milch".into(), "Brot".into()])
        .unwrap();
    assert_eq!(rows.len(), 2);
    assert_ne!(rows[0].id, rows[1].id);
    assert_eq!(titles(&workspace, &id), vec!["Milch", "Brot"]);
    assert_eq!(stored_title(&workspace, &rows[0].id), "Milch");
    let conn = common::reader(&workspace);
    let kind: String = conn
        .query_row("SELECT kind FROM doc WHERE id = ?1", [&rows[0].id], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(kind, "page");
    // System properties (DB-13): created and last changed.
    let row = &workspace.records(&id, false).unwrap()[0];
    assert!(row.created_at > 0 && row.updated_at >= row.created_at);
    // Records stay out of the page tree.
    let in_tree: i64 = conn
        .query_row(
            "SELECT count(*) FROM page WHERE id = ?1",
            [&rows[0].id],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(in_tree, 0);
    workspace.close().unwrap();
}

#[test]
fn renaming_changes_only_what_differs_and_merges_with_other_edits() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[]);
    let record = workspace
        .create_records(&id, vec!["Einkauf".into()])
        .unwrap()[0]
        .id
        .clone();

    // Another device edits the same title at the same time, starting from the same state.
    let other = Doc::new();
    other
        .transact_mut()
        .apply_update(Update::decode_v1(&workspace.load_state(&record).unwrap()).unwrap())
        .unwrap();
    let before = other.transact().state_vector();
    {
        let mut txn = other.transact_mut();
        let Some(Out::YText(text)) = txn.get_map(RECORD).unwrap().get(&txn, "title") else {
            panic!("no title");
        };
        text.insert(&mut txn, 0, "Großer ");
    }
    let theirs = other.transact().encode_state_as_update_v1(&before);

    let previous = workspace
        .set_record_title(&record, "Einkaufsliste")
        .unwrap();
    assert_eq!(previous, "Einkauf");
    workspace.save_updates(&record, vec![theirs]).unwrap();
    // Both edits are kept, character by character (BH-OFF-04).
    assert_eq!(stored_title(&workspace, &record), "Großer Einkaufsliste");
    workspace.flush_search_index();
    assert_eq!(titles(&workspace, &id), vec!["Großer Einkaufsliste"]);
    workspace.close().unwrap();
}

#[test]
fn trashed_records_leave_the_view_and_come_back() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[]);
    let rows = workspace
        .create_records(&id, vec!["A".into(), "B".into(), "C".into()])
        .unwrap();
    workspace
        .trash_records(vec![rows[0].id.clone(), rows[2].id.clone()], true)
        .unwrap();
    assert_eq!(titles(&workspace, &id), vec!["B"]);
    let trashed: Vec<String> = workspace
        .records(&id, true)
        .unwrap()
        .into_iter()
        .map(|row| row.title)
        .collect();
    assert_eq!(trashed, vec!["A", "C"]);
    workspace
        .trash_records(vec![rows[0].id.clone()], false)
        .unwrap();
    assert_eq!(titles(&workspace, &id), vec!["A", "B"]);
    workspace.close().unwrap();
}

#[test]
fn projections_are_rebuilt_from_the_documents() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[("p-a", "Anzahl", "number", "a0")]);
    let rows = workspace
        .create_records(&id, vec!["Eins".into(), "Zwei".into()])
        .unwrap();
    workspace.set_record_title(&rows[1].id, "Zwo").unwrap();
    workspace
        .trash_records(vec![rows[0].id.clone()], true)
        .unwrap();
    workspace.flush_search_index();
    let snapshot = |workspace: &Workspace| {
        (
            workspace.records(&id, false).unwrap(),
            workspace.records(&id, true).unwrap(),
            projected_properties(workspace, &id),
        )
    };
    let before = snapshot(&workspace);
    {
        let conn =
            Connection::open(workspace.dir().join(notiz_core::workspace::DATABASE_FILE)).unwrap();
        conn.execute_batch("DELETE FROM record; DELETE FROM collection_property;")
            .unwrap();
    }
    assert!(workspace.records(&id, false).unwrap().is_empty());
    workspace.rebuild_collections().unwrap();
    assert_eq!(snapshot(&workspace), before);
    workspace.close().unwrap();
}

#[test]
fn a_record_changed_by_a_plain_update_is_projected_by_the_indexer() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[]);
    // A record written outside the write API (e.g. restored from a version, merged, imported).
    let record = workspace.create_doc(DocKind::Page).unwrap();
    let doc = Doc::new();
    let map = doc.get_or_insert_map(RECORD);
    let update = {
        let mut txn = doc.transact_mut();
        map.insert(&mut txn, "collectionId", id.as_str());
        map.insert(&mut txn, "title", TextPrelim::new("Von woanders"));
        map.insert(&mut txn, "createdAt", Any::from(1_700_000_000_000_f64));
        map.insert(&mut txn, "trashedAt", Any::Null);
        txn.encode_update_v1()
    };
    workspace.save_updates(&record, vec![update]).unwrap();
    workspace.flush_search_index();
    assert_eq!(titles(&workspace, &id), vec!["Von woanders"]);
    workspace.close().unwrap();
}
