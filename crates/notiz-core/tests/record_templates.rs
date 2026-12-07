//! Record templates (M16-5, TPL-02, D-109): a record document marked `template`. It is projected
//! into `record_template`, so views, search, links and the calendar never show it; it opens like a
//! record, goes to the trash and back, and new records are copied from it (and templates from
//! records) in one transaction.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use notiz_core::collection::{PROPERTIES, RecordCopy, Value, ViewQuery};
use notiz_core::crdt_text;
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use yrs::types::xml::{Xml, XmlFragment, XmlTextPrelim};
use yrs::{Any, Doc, Map, MapPrelim, ReadTxn, StateVector, Transact, XmlElementPrelim};

/// A collection in the page tree with a text and a date property.
fn collection(workspace: &Workspace, tree: &common::Tree, title: &str) -> String {
    let id = workspace.create_doc(DocKind::Database).unwrap();
    let doc = Doc::new();
    let properties = doc.get_or_insert_map(PROPERTIES);
    let update = {
        let mut txn = doc.transact_mut();
        for (property, kind, key) in [("note", "text", "a0"), ("due", "date", "a1")] {
            let entry = properties.insert(&mut txn, property, MapPrelim::default());
            entry.insert(&mut txn, "name", property);
            entry.insert(&mut txn, "type", kind);
            entry.insert(&mut txn, "sortKey", key);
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

fn note(text: &str) -> Value {
    Value::Text { v: text.into() }
}

fn due(day: &str) -> Value {
    Value::Date {
        start: day.into(),
        end: None,
        tz: None,
    }
}

/// A template "Fehlerbericht" with values and a paragraph.
fn template(workspace: &Workspace, collection: &str) -> String {
    let id = workspace
        .create_record_template(collection, "Fehlerbericht")
        .unwrap()
        .id;
    workspace
        .set_record_value(&id, "note", Some(note("Schritte zum Nachstellen")))
        .unwrap();
    workspace
        .set_record_value(&id, "due", Some(due("2026-11-20")))
        .unwrap();
    workspace
        .save_updates(&id, vec![common::page_text("Erwartet und beobachtet")])
        .unwrap();
    id
}

fn titles_in_view(workspace: &Workspace, collection: &str) -> Vec<String> {
    workspace
        .query_view(collection, &ViewQuery::default(), 0, 100)
        .unwrap()
        .rows
        .into_iter()
        .map(|row| row.title)
        .collect()
}

fn blocks_text(workspace: &Workspace, id: &str) -> String {
    crdt_text::page_content(&workspace.load_state(id).unwrap())
        .unwrap()
        .text
}

#[test]
fn a_template_opens_like_a_record_but_no_list_of_records_shows_it() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let bugs = collection(&workspace, &tree, "Fehler");
    let crash = workspace
        .create_records(&bugs, vec!["Absturz beim Speichern".into()])
        .unwrap()
        .remove(0)
        .id;
    workspace
        .set_record_value(&crash, "due", Some(due("2026-11-20")))
        .unwrap();
    let id = template(&workspace, &bugs);

    // Opened by id: a template, with its values.
    let info = workspace.record_info(&id).unwrap().unwrap();
    assert!(info.template);
    assert_eq!(info.title, "Fehlerbericht");
    assert_eq!(
        info.values.get("note"),
        Some(&note("Schritte zum Nachstellen"))
    );
    let listed = workspace.record_templates(&bugs).unwrap();
    assert_eq!(listed.len(), 1);
    assert!(listed[0].template && listed[0].id == id);

    // Not in the view, the record list, links, the search or the calendar.
    assert_eq!(
        titles_in_view(&workspace, &bugs),
        ["Absturz beim Speichern"]
    );
    assert_eq!(workspace.records(&bugs, false).unwrap().len(), 1);
    assert!(
        workspace
            .find_records("Fehlerbericht", 10)
            .unwrap()
            .is_empty()
    );
    workspace.flush_search_index();
    assert!(workspace.search("Fehlerbericht", 10).unwrap().is_empty());
    assert!(workspace.search("beobachtet", 10).unwrap().is_empty());
    let day = 1_795_132_800_000.0; // 2026-11-20 00:00 UTC
    let items = workspace
        .calendar_items(day - 86_400_000.0 * 2.0, day + 86_400_000.0 * 2.0)
        .unwrap();
    assert_eq!(items.len(), 1, "{items:?}");
    assert_eq!(items[0].title, "Absturz beim Speichern");

    // Rebuilt from the documents, it is still a template.
    workspace.rebuild_collections().unwrap();
    assert_eq!(workspace.record_templates(&bugs).unwrap().len(), 1);
    assert_eq!(
        titles_in_view(&workspace, &bugs),
        ["Absturz beim Speichern"]
    );
}

#[test]
fn a_new_record_from_a_template_has_its_values_and_blocks_and_the_template_stays() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let bugs = collection(&workspace, &tree, "Fehler");
    let id = template(&workspace, &bugs);

    let copy = RecordCopy {
        title: "Fehlerbericht 20.11.2026".into(),
        template: false,
        content: common::page_text("Erwartet und beobachtet"),
    };
    let row = workspace.copy_record(&id, copy).unwrap();
    assert!(!row.template);
    assert_eq!(row.collection_id, bugs);
    assert_eq!(
        row.values.get("note"),
        Some(&note("Schritte zum Nachstellen"))
    );
    assert_eq!(row.values.get("due"), Some(&due("2026-11-20")));
    assert_eq!(blocks_text(&workspace, &row.id), "Erwartet und beobachtet");
    assert_eq!(
        titles_in_view(&workspace, &bugs),
        ["Fehlerbericht 20.11.2026"]
    );
    workspace.flush_search_index();
    assert_eq!(workspace.search("beobachtet", 10).unwrap().len(), 1);

    // A value of the new record changes, the template keeps its own.
    workspace
        .set_record_value(&row.id, "note", Some(note("Nur unter Windows")))
        .unwrap();
    let kept = workspace.record_info(&id).unwrap().unwrap();
    assert_eq!(
        kept.values.get("note"),
        Some(&note("Schritte zum Nachstellen"))
    );

    // And back: a record becomes a new template.
    let copy = RecordCopy {
        title: "Windows-Fehler".into(),
        template: true,
        content: common::page_text("Version des Systems"),
    };
    let second = workspace.copy_record(&row.id, copy).unwrap();
    assert!(second.template);
    assert_eq!(second.values.get("note"), Some(&note("Nur unter Windows")));
    assert_eq!(workspace.record_templates(&bugs).unwrap().len(), 2);
    assert_eq!(
        titles_in_view(&workspace, &bugs),
        ["Fehlerbericht 20.11.2026"]
    );
}

#[test]
fn copied_blocks_that_touch_more_than_the_blocks_are_refused_and_nothing_is_made() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let bugs = collection(&workspace, &tree, "Fehler");
    let id = template(&workspace, &bugs);

    // An update that would also write the record part (it could turn the copy into something else).
    let doc = Doc::new();
    let record = doc.get_or_insert_map("record");
    record.insert(&mut doc.transact_mut(), "template", true);
    let content = doc
        .transact()
        .encode_state_as_update_v1(&StateVector::default());
    let copy = RecordCopy {
        title: "Kopie".into(),
        template: false,
        content,
    };
    assert!(workspace.copy_record(&id, copy).is_err());
    let garbage = RecordCopy {
        title: "Kopie".into(),
        template: false,
        content: vec![7, 7, 7],
    };
    assert!(workspace.copy_record(&id, garbage).is_err());
    assert!(titles_in_view(&workspace, &bugs).is_empty());
    assert_eq!(workspace.record_templates(&bugs).unwrap().len(), 1);
}

/// Blocks with one paragraph that links to a page, as the editor stores them.
fn linking_blocks(target: &str) -> Vec<u8> {
    let doc = Doc::new();
    let fragment = doc.get_or_insert_xml_fragment(crdt_text::CONTENT_FRAGMENT);
    {
        let mut txn = doc.transact_mut();
        let group = fragment.push_back(&mut txn, XmlElementPrelim::empty("blockGroup"));
        let container = group.push_back(&mut txn, XmlElementPrelim::empty("blockContainer"));
        container.insert_attribute(&mut txn, "id", "b1");
        let paragraph = container.push_back(&mut txn, XmlElementPrelim::empty("paragraph"));
        paragraph.push_back(&mut txn, XmlTextPrelim::new("Siehe "));
        let link = paragraph.push_back(&mut txn, XmlElementPrelim::empty("pageRef"));
        link.insert_attribute(&mut txn, "pageId", target);
    }
    doc.transact()
        .encode_state_as_update_v1(&StateVector::default())
}

#[test]
fn a_link_in_a_template_is_no_backlink_until_a_record_is_made_from_it() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let bugs = collection(&workspace, &tree, "Fehler");
    let guide = common::add_page(&workspace, &tree, "Anleitung", "So wird gemeldet");
    let id = template(&workspace, &bugs);
    workspace
        .save_updates(&id, vec![linking_blocks(&guide)])
        .unwrap();
    workspace.flush_search_index();
    assert!(workspace.backlinks(&guide).unwrap().links.is_empty());

    let copy = RecordCopy {
        title: "Absturz".into(),
        template: false,
        content: linking_blocks(&guide),
    };
    let row = workspace.copy_record(&id, copy).unwrap();
    workspace.flush_search_index();
    let links = workspace.backlinks(&guide).unwrap().links;
    assert_eq!(links.len(), 1);
    assert_eq!(links[0].page_id, row.id);
}

#[test]
fn a_template_goes_to_the_trash_and_comes_back_as_a_template() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let bugs = collection(&workspace, &tree, "Fehler");
    let id = template(&workspace, &bugs);

    workspace.trash_records(vec![id.clone()], true).unwrap();
    assert!(workspace.record_templates(&bugs).unwrap().is_empty());
    let trashed = workspace.trashed_records(10).unwrap();
    assert_eq!(trashed.len(), 1);
    assert!(trashed[0].template && trashed[0].id == id);
    // The collection's own trash lists records only.
    let query = ViewQuery {
        trashed: true,
        ..ViewQuery::default()
    };
    assert_eq!(workspace.query_view(&bugs, &query, 0, 10).unwrap().total, 0);

    workspace.trash_records(vec![id.clone()], false).unwrap();
    assert_eq!(workspace.record_templates(&bugs).unwrap().len(), 1);
    assert!(workspace.trashed_records(10).unwrap().is_empty());
    assert!(titles_in_view(&workspace, &bugs).is_empty());

    // Deleted for good from the trash: gone from every list.
    workspace.trash_records(vec![id.clone()], true).unwrap();
    workspace.delete_records_forever(vec![id.clone()]).unwrap();
    assert!(workspace.trashed_records(10).unwrap().is_empty());
    assert!(workspace.record_templates(&bugs).unwrap().is_empty());
    assert!(workspace.record_info(&id).unwrap().is_none());
}
