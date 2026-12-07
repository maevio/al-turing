//! Duplicating a collection (NAV-14, D-133, DS-T63): its records and record templates that are not
//! in the trash go into the duplicate in one transaction, with symbols, values and their order; the
//! schema and the blocks follow from the frontend. Nothing goes into a collection in use, from or
//! into a page, and a failure leaves nothing behind.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use notiz_core::collection::{PROPERTIES, RECORD, RecordRow, Value};
use notiz_core::db;
use notiz_core::update_log::DocKind;
use notiz_core::workspace::{DATABASE_FILE, Workspace};
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, Map, MapPrelim, ReadTxn, Transact, Update};

/// The schema both collections share: a text and a number property.
fn schema() -> Vec<u8> {
    let doc = Doc::new();
    let properties = doc.get_or_insert_map(PROPERTIES);
    let mut txn = doc.transact_mut();
    for (property, kind, key) in [("note", "text", "a0"), ("hours", "number", "a1")] {
        let entry = properties.insert(&mut txn, property, MapPrelim::default());
        entry.insert(&mut txn, "name", property);
        entry.insert(&mut txn, "type", kind);
        entry.insert(&mut txn, "sortKey", key);
        entry.insert(&mut txn, "deletedAt", Any::Null);
    }
    txn.encode_update_v1()
}

/// A collection in the page tree, with the schema.
fn collection(workspace: &Workspace, tree: &common::Tree, title: &str) -> String {
    let id = workspace.create_doc(DocKind::Database).unwrap();
    workspace.save_updates(&id, vec![schema()]).unwrap();
    workspace.refresh_collection(&id).unwrap();
    common::save_tree(workspace, tree.set_title(&id, title));
    id
}

/// Gives a record a symbol, as the frontend does in its document.
fn set_icon(workspace: &Workspace, id: &str, icon: &str) {
    let doc = Doc::new();
    let state = workspace.load_state(id).unwrap();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&state).unwrap())
        .unwrap();
    let before = doc.transact().state_vector();
    let record = doc.get_or_insert_map(RECORD);
    record.insert(&mut doc.transact_mut(), "icon", icon);
    let update = doc.transact().encode_state_as_update_v1(&before);
    workspace.save_updates(id, vec![update]).unwrap();
}

fn titles(rows: &[RecordRow]) -> Vec<&str> {
    rows.iter().map(|row| row.title.as_str()).collect()
}

fn docs(workspace: &Workspace) -> i64 {
    common::reader(workspace)
        .query_row("SELECT COUNT(*) FROM doc", [], |row| row.get(0))
        .unwrap()
}

#[test]
fn a_duplicate_gets_the_records_and_templates_in_use_with_their_values_in_order() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let source = collection(&workspace, &tree, "Aufgaben");
    let rows = workspace
        .create_records(&source, vec!["Planen".into(), "Bauen".into(), "Alt".into()])
        .unwrap();
    let (plan, build, old) = (&rows[0].id, &rows[1].id, &rows[2].id);
    let first = Value::Text { v: "zuerst".into() };
    let hours = Value::Number { v: 3.5 };
    workspace
        .set_record_value(plan, "note", Some(first.clone()))
        .unwrap();
    workspace
        .set_record_value(build, "hours", Some(hours.clone()))
        .unwrap();
    set_icon(&workspace, build, "🔨");
    workspace
        .save_updates(build, vec![common::page_text("Werkzeug holen")])
        .unwrap();
    workspace.trash_records(vec![old.clone()], true).unwrap();
    let template = workspace
        .create_record_template(&source, "Vorlage")
        .unwrap()
        .id;

    let target = workspace.create_doc(DocKind::Database).unwrap();
    let copies = workspace.copy_records_into(&source, &target).unwrap();
    // The schema comes after the records, from the frontend; their values follow it then.
    workspace.save_updates(&target, vec![schema()]).unwrap();
    workspace.refresh_collection(&target).unwrap();

    // The oldest first, the one in the trash left out, every copy new.
    let sources: Vec<&str> = copies.iter().map(|copy| copy.source_id.as_str()).collect();
    assert_eq!(sources, [plan.as_str(), build.as_str(), template.as_str()]);
    assert!(copies.iter().all(|copy| copy.id != copy.source_id));
    // Only Bauen has blocks: the others need not be opened to copy them.
    let blocks: Vec<bool> = copies.iter().map(|copy| copy.has_blocks).collect();
    assert_eq!(blocks, [false, true, false]);
    let copied = workspace.records(&target, false).unwrap();
    assert_eq!(titles(&copied), ["Planen", "Bauen"]);
    assert!(copied.iter().all(|row| row.collection_id == target));
    assert_eq!(copied[0].id, copies[0].id);
    assert_eq!(copied[0].values.get("note"), Some(&first));
    assert_eq!(copied[1].values.get("hours"), Some(&hours));
    assert_eq!(copied[1].icon.as_deref(), Some("🔨"));
    assert!(copied[0].created_at < copied[1].created_at);
    assert!(workspace.records(&target, true).unwrap().is_empty());
    let templates = workspace.record_templates(&target).unwrap();
    assert_eq!(titles(&templates), ["Vorlage"]);
    assert!(templates[0].template && templates[0].id == copies[2].id);

    // The original is as it was.
    assert_eq!(
        titles(&workspace.records(&source, false).unwrap()),
        ["Planen", "Bauen"]
    );
    assert_eq!(titles(&workspace.records(&source, true).unwrap()), ["Alt"]);
    assert_eq!(workspace.record_templates(&source).unwrap().len(), 1);

    // Rebuilt from the documents, the copies are still there.
    workspace.rebuild_collections().unwrap();
    assert_eq!(
        titles(&workspace.records(&target, false).unwrap()),
        ["Planen", "Bauen"]
    );
    assert_eq!(workspace.record_templates(&target).unwrap().len(), 1);
}

#[test]
fn nothing_goes_into_a_collection_in_use_or_from_or_into_a_page() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let source = collection(&workspace, &tree, "Aufgaben");
    workspace
        .create_records(&source, vec!["Planen".into()])
        .unwrap();
    let used = collection(&workspace, &tree, "Andere");
    workspace
        .create_records(&used, vec!["Schon da".into()])
        .unwrap();
    let page = common::add_page(&workspace, &tree, "Notiz", "Text");
    let before = docs(&workspace);

    assert!(workspace.copy_records_into(&source, &used).is_err());
    assert!(workspace.copy_records_into(&source, &source).is_err());
    assert!(workspace.copy_records_into(&source, &page).is_err());
    assert!(workspace.copy_records_into(&page, &used).is_err());
    assert!(workspace.copy_records_into(&source, "unbekannt").is_err());

    assert_eq!(docs(&workspace), before);
    assert_eq!(
        titles(&workspace.records(&used, false).unwrap()),
        ["Schon da"]
    );
    assert_eq!(
        titles(&workspace.records(&source, false).unwrap()),
        ["Planen"]
    );
    // An empty collection makes an empty duplicate.
    let empty = collection(&workspace, &tree, "Leer");
    let target = workspace.create_doc(DocKind::Database).unwrap();
    assert!(
        workspace
            .copy_records_into(&empty, &target)
            .unwrap()
            .is_empty()
    );
}

#[test]
fn a_record_that_cannot_be_read_stops_the_copy_and_leaves_nothing_behind() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let source = collection(&workspace, &tree, "Aufgaben");
    let rows = workspace
        .create_records(&source, vec!["Planen".into(), "Bauen".into()])
        .unwrap();
    // A stored change that cannot be read (only possible through damage outside the app), in the
    // second record: the first one is copied before the copy fails.
    {
        let conn = db::open(&workspace.dir().join(DATABASE_FILE)).unwrap();
        conn.execute(
            "INSERT INTO doc_update (doc_id, data, created_at, device_id) VALUES (?1, x'00ff', 0, 'x')",
            [&rows[1].id],
        )
        .unwrap();
    }
    let target = workspace.create_doc(DocKind::Database).unwrap();
    let before = docs(&workspace);

    assert!(workspace.copy_records_into(&source, &target).is_err());
    assert_eq!(docs(&workspace), before);
    // Not even in the projection, so the duplicate counts as empty for another attempt.
    let count: i64 = common::reader(&workspace)
        .query_row(
            "SELECT COUNT(*) FROM record WHERE collection_id = ?1",
            [&target],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(count, 0);
}
