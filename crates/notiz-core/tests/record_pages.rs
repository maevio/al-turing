//! Records as pages (roadmap M7-7, DB-32; docs/DATABASES.md §10, D-75): opened by id, found by the
//! search with their collection as their place, in links, in the trash, and deleted only on request.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::collection::{PROPERTIES, Value};
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use rusqlite::Connection;
use yrs::{Any, Doc, Map, MapPrelim, Transact};

mod common;

/// A collection in the page tree, with two text properties, a web address, an e-mail address and a
/// phone number.
fn collection(workspace: &Workspace, tree: &common::Tree, title: &str) -> String {
    let id = workspace.create_doc(DocKind::Database).unwrap();
    let doc = Doc::new();
    let properties = doc.get_or_insert_map(PROPERTIES);
    let update = {
        let mut txn = doc.transact_mut();
        for (property, kind) in [
            ("note", "text"),
            ("price", "text"),
            ("site", "url"),
            ("mail", "email"),
            ("call", "phone"),
        ] {
            let entry = properties.insert(&mut txn, property, MapPrelim::default());
            entry.insert(&mut txn, "name", property);
            entry.insert(&mut txn, "type", kind);
            entry.insert(&mut txn, "sortKey", "a0");
            entry.insert(&mut txn, "deletedAt", Any::Null);
        }
        txn.encode_update_v1()
    };
    workspace.save_updates(&id, vec![update]).unwrap();
    workspace.refresh_collection(&id).unwrap();
    common::save_tree(workspace, tree.set_title(&id, title));
    workspace.flush_search_index();
    id
}

fn record(workspace: &Workspace, collection: &str, title: &str) -> String {
    workspace
        .create_records(collection, vec![title.into()])
        .unwrap()
        .remove(0)
        .id
}

/// Blocks in a record's own document, as the editor writes them.
fn write_blocks(workspace: &Workspace, record: &str, text: &str) {
    workspace
        .save_updates(record, vec![common::page_text(text)])
        .unwrap();
}

fn hits(workspace: &Workspace, query: &str) -> Vec<(String, Vec<String>)> {
    workspace.flush_search_index();
    workspace
        .search(query, 20)
        .unwrap()
        .into_iter()
        .map(|hit| (hit.title, hit.path))
        .collect()
}

#[test]
fn a_record_is_found_by_title_values_and_blocks_with_its_collection_as_its_place() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let id = collection(&workspace, &tree, "Einkauf");
    let milk = record(&workspace, &id, "Hafermilch");
    workspace
        .set_record_value(
            &milk,
            "note",
            Some(Value::Text {
                v: "ungesüßt".into(),
            }),
        )
        .unwrap();
    write_blocks(&workspace, &milk, "Steht im Kühlregal hinten");

    let expected = vec![("Hafermilch".to_owned(), vec!["Einkauf".to_owned()])];
    assert_eq!(hits(&workspace, "Hafermilch"), expected);
    assert_eq!(hits(&workspace, "ungesüßt"), expected);
    assert_eq!(hits(&workspace, "Kühlregal"), expected);

    // A new title is found, the old one no longer.
    workspace.set_record_title(&milk, "Sojamilch").unwrap();
    assert_eq!(hits(&workspace, "Hafermilch"), Vec::new());
    assert_eq!(
        hits(&workspace, "Sojamilch"),
        vec![("Sojamilch".to_owned(), vec!["Einkauf".to_owned()])]
    );
    workspace.close().unwrap();
}

#[test]
fn addresses_and_phone_numbers_are_found_too() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let id = collection(&workspace, &tree, "Lieferanten");
    let baker = record(&workspace, &id, "Bäckerei");
    for (property, value) in [
        (
            "site",
            Value::Url {
                v: "https://brot-krume.example".into(),
            },
        ),
        (
            "mail",
            Value::Email {
                v: "bestellung@krume.example".into(),
            },
        ),
        (
            "call",
            Value::Phone {
                v: "030 7654321".into(),
            },
        ),
    ] {
        workspace
            .set_record_value(&baker, property, Some(value))
            .unwrap();
    }
    let expected = vec![("Bäckerei".to_owned(), vec!["Lieferanten".to_owned()])];
    assert_eq!(hits(&workspace, "krume"), expected);
    assert_eq!(hits(&workspace, "bestellung@krume.example"), expected);
    assert_eq!(hits(&workspace, "7654321"), expected);
    workspace.close().unwrap();
}

#[test]
fn records_in_a_trash_are_not_found() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let id = collection(&workspace, &tree, "Einkauf");
    let milk = record(&workspace, &id, "Hafermilch");
    assert_eq!(hits(&workspace, "Hafermilch").len(), 1);

    workspace.trash_records(vec![milk.clone()], true).unwrap();
    assert!(hits(&workspace, "Hafermilch").is_empty());
    workspace.trash_records(vec![milk], false).unwrap();
    assert_eq!(hits(&workspace, "Hafermilch").len(), 1);

    // With its collection in the trash, a record is hidden and comes back with it.
    common::save_tree(&workspace, tree.trash(&id));
    assert!(hits(&workspace, "Hafermilch").is_empty());
    workspace.close().unwrap();
}

#[test]
fn a_record_is_opened_by_its_id_with_values_as_the_property_shows_them() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let id = collection(&workspace, &tree, "Einkauf");
    let milk = record(&workspace, &id, "Milch");
    workspace
        .set_record_value(&milk, "price", Some(Value::Text { v: "12,5".into() }))
        .unwrap();

    let info = workspace.record_info(&milk).unwrap().unwrap();
    assert_eq!(
        (info.title.as_str(), info.collection_id.as_str()),
        ("Milch", id.as_str())
    );
    assert_eq!(info.values["price"], Value::Text { v: "12,5".into() });
    assert_eq!(workspace.record_info("nothing").unwrap(), None);
    workspace.close().unwrap();
}

#[test]
fn links_find_records_without_regard_to_case_and_accents() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let id = collection(&workspace, &tree, "Einkauf");
    let other = collection(&workspace, &tree, "Andere");
    let apples = record(&workspace, &id, "Äpfel");
    record(&workspace, &id, "Birnen");
    let gone = record(&workspace, &other, "Apfelsaft");
    workspace.trash_records(vec![gone], true).unwrap();
    workspace.rebuild_page_projection().unwrap();

    let found = workspace.find_records("apf", 10).unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].id, apples);
    assert!(workspace.find_records("nichts", 10).unwrap().is_empty());
    assert_eq!(workspace.find_records("", 1).unwrap().len(), 1);
    assert_eq!(workspace.find_records("", 0).unwrap().len(), 0);
    workspace.close().unwrap();
}

#[test]
fn links_find_no_records_of_a_collection_that_cannot_be_seen() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let shown = collection(&workspace, &tree, "Einkauf");
    let trashed = collection(&workspace, &tree, "Alt");
    let below = collection(&workspace, &tree, "Darunter");
    common::save_tree(&workspace, tree.set_parent(&below, &trashed));
    common::save_tree(&workspace, tree.trash(&trashed));
    // A collection no longer in the tree, like the duplicate of one undone (NAV-14).
    let gone = collection(&workspace, &tree, "Kopie");
    common::save_tree(&workspace, tree.remove(&gone));
    let apples = record(&workspace, &shown, "Apfel");
    for id in [&trashed, &below, &gone] {
        record(&workspace, id, "Apfelkuchen");
    }
    workspace.rebuild_page_projection().unwrap();

    let found = workspace.find_records("apfel", 10).unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].id, apples);
    workspace.close().unwrap();
}

#[test]
fn deleting_for_good_takes_a_record_out_of_everything_and_stays_after_a_rebuild() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let id = collection(&workspace, &tree, "Einkauf");
    let milk = record(&workspace, &id, "Hafermilch");
    let bread = record(&workspace, &id, "Brot");
    workspace
        .set_record_value(&milk, "note", Some(Value::Text { v: "kalt".into() }))
        .unwrap();
    workspace.trash_records(vec![milk.clone()], true).unwrap();

    let trashed = workspace.trashed_records(100).unwrap();
    assert_eq!(trashed.len(), 1);
    assert_eq!(trashed[0].title, "Hafermilch");

    workspace
        .delete_records_forever(vec![milk.clone()])
        .unwrap();
    assert!(workspace.trashed_records(100).unwrap().is_empty());
    assert_eq!(workspace.record_info(&milk).unwrap(), None);
    assert!(hits(&workspace, "Hafermilch").is_empty());
    {
        let conn =
            Connection::open(workspace.dir().join(notiz_core::workspace::DATABASE_FILE)).unwrap();
        let values: i64 = conn
            .query_row("SELECT count(*) FROM record_value", [], |row| row.get(0))
            .unwrap();
        assert_eq!(values, 0);
    }

    // Projections and index built anew: it does not come back, the other record does.
    workspace.rebuild_collections().unwrap();
    assert_eq!(workspace.record_info(&milk).unwrap(), None);
    assert_eq!(
        workspace.record_info(&bread).unwrap().unwrap().title,
        "Brot"
    );

    // Only what is in the trash can go; a record in use is refused and stays.
    assert!(
        workspace
            .delete_records_forever(vec![bread.clone()])
            .is_err()
    );
    assert!(workspace.record_info(&bread).unwrap().is_some());
    workspace.close().unwrap();
}
