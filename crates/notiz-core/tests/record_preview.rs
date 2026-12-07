//! The picture of a record (M34-5, DB-22): the first stored image of its content. The indexer finds
//! it, the rows of a view carry it for the gallery, and a rebuilt projection keeps it.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use notiz_core::collection::{PROPERTIES, RecordCopy, ViewQuery};
use notiz_core::crdt_text::CONTENT_FRAGMENT;
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use yrs::types::xml::{Xml, XmlFragment};
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, Map, MapPrelim, ReadTxn, Transact, Update, XmlElementPrelim};

/// A collection in the page tree with a text property.
fn collection(workspace: &Workspace, tree: &common::Tree) -> String {
    let id = workspace.create_doc(DocKind::Database).unwrap();
    let doc = Doc::new();
    let properties = doc.get_or_insert_map(PROPERTIES);
    let update = {
        let mut txn = doc.transact_mut();
        let entry = properties.insert(&mut txn, "note", MapPrelim::default());
        entry.insert(&mut txn, "name", "Notiz");
        entry.insert(&mut txn, "type", "text");
        entry.insert(&mut txn, "sortKey", "a0");
        entry.insert(&mut txn, "deletedAt", Any::Null);
        txn.encode_update_v1()
    };
    workspace.save_updates(&id, vec![update]).unwrap();
    workspace.refresh_collection(&id).unwrap();
    common::save_tree(workspace, tree.set_title(&id, "Reisen"));
    workspace.flush_search_index();
    id
}

/// Image blocks with these addresses, in this order.
fn images(urls: &[&str]) -> Vec<u8> {
    let doc = Doc::new();
    let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
    let mut txn = doc.transact_mut();
    let group = fragment.push_back(&mut txn, XmlElementPrelim::empty("blockGroup"));
    for url in urls {
        let container = group.push_back(&mut txn, XmlElementPrelim::empty("blockContainer"));
        let image = container.push_back(&mut txn, XmlElementPrelim::empty("image"));
        image.insert_attribute(&mut txn, "url", *url);
    }
    txn.encode_update_v1()
}

/// The change that empties the content of a stored record.
fn emptied(workspace: &Workspace, id: &str) -> Vec<u8> {
    let doc = Doc::new();
    {
        let state = Update::decode_v1(&workspace.load_state(id).unwrap()).unwrap();
        doc.transact_mut().apply_update(state).unwrap();
    }
    let before = doc.transact().state_vector();
    let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
    {
        let mut txn = doc.transact_mut();
        let length = fragment.len(&txn);
        fragment.remove_range(&mut txn, 0, length);
    }
    doc.transact().encode_state_as_update_v1(&before)
}

fn picture(workspace: &Workspace, collection: &str, id: &str) -> Option<String> {
    workspace
        .query_view(collection, &ViewQuery::default(), 0, 100)
        .unwrap()
        .rows
        .into_iter()
        .find(|row| row.id == id)
        .unwrap()
        .preview
}

#[test]
fn the_first_stored_image_of_a_record_is_its_picture_in_a_view() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let trips = collection(&workspace, &tree);
    let records = workspace
        .create_records(&trips, vec!["Rom".into(), "Oslo".into()])
        .unwrap();
    let (rome, oslo) = (records[0].id.clone(), records[1].id.clone());
    // An address from the web is never loaded, so it is no picture, nor is a broken address; the
    // stored image after them is.
    let (first, second) = ("a".repeat(64), "b".repeat(64));
    workspace
        .save_updates(
            &rome,
            vec![images(&[
                "https://example.com/a.jpg",
                "attachment:aaa",
                &format!("attachment:{first}"),
                &format!("attachment:{second}"),
            ])],
        )
        .unwrap();
    workspace.flush_search_index();
    assert_eq!(picture(&workspace, &trips, &rome), Some(first.clone()));
    assert_eq!(picture(&workspace, &trips, &oslo), None);

    // Rebuilt from the documents, the record keeps its picture.
    workspace.rebuild_collections().unwrap();
    assert_eq!(picture(&workspace, &trips, &rome), Some(first));

    // Without images in its content, it has none any more.
    let change = emptied(&workspace, &rome);
    workspace.save_updates(&rome, vec![change]).unwrap();
    workspace.flush_search_index();
    assert_eq!(picture(&workspace, &trips, &rome), None);
}

#[test]
fn a_copied_record_has_its_picture_at_once() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let trips = collection(&workspace, &tree);
    let rome = workspace
        .create_records(&trips, vec!["Rom".into()])
        .unwrap()
        .remove(0)
        .id;
    // The copy is written in one transaction with its blocks: no need to wait for the indexer.
    let copy = workspace
        .copy_record(
            &rome,
            RecordCopy {
                title: "Rom (Kopie)".into(),
                template: false,
                content: images(&[&format!("attachment:{}", "a".repeat(64))]),
            },
        )
        .unwrap()
        .id;
    assert_eq!(picture(&workspace, &trips, &copy), Some("a".repeat(64)));
}
