//! The cover of a record (M34-6, ED-35): written by the core into the record, projected for views
//! and preferred to the first image of the content as the record's picture in a gallery. Copies keep
//! it, only stored pictures are accepted, and the attachment it shows counts as used.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use notiz_core::collection::{RecordCopy, RecordCover, ViewQuery};
use notiz_core::crdt_text::CONTENT_FRAGMENT;
use notiz_core::error::CoreError;
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use yrs::types::xml::{Xml, XmlFragment};
use yrs::{Doc, Transact, XmlElementPrelim};

const NOW: i64 = 1_800_000_000_000;
const PICTURE: &[u8] = b"\x89PNG ein Titelbild";
const OTHER: &[u8] = b"\x89PNG ein Bild im Inhalt";

fn collection(workspace: &Workspace, tree: &common::Tree) -> String {
    let id = workspace.create_doc(DocKind::Database).unwrap();
    workspace.refresh_collection(&id).unwrap();
    common::save_tree(workspace, tree.set_title(&id, "Reisen"));
    id
}

fn record(workspace: &Workspace, collection: &str, title: &str) -> String {
    workspace
        .create_records(collection, vec![title.into()])
        .unwrap()
        .remove(0)
        .id
}

fn stored(workspace: &Workspace, bytes: &[u8]) -> String {
    workspace
        .put_attachment(bytes, "image/png", Some("Bild.png"))
        .unwrap()
        .hash
}

fn cover(hash: &str, y: f64) -> RecordCover {
    RecordCover {
        url: format!("attachment:{hash}"),
        y,
    }
}

/// One image block with this address.
fn image(url: &str) -> Vec<u8> {
    let doc = Doc::new();
    let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
    let mut txn = doc.transact_mut();
    let group = fragment.push_back(&mut txn, XmlElementPrelim::empty("blockGroup"));
    let container = group.push_back(&mut txn, XmlElementPrelim::empty("blockContainer"));
    let block = container.push_back(&mut txn, XmlElementPrelim::empty("image"));
    block.insert_attribute(&mut txn, "url", url);
    txn.encode_update_v1()
}

/// The record as a view shows it: its cover and its picture.
fn in_view(
    workspace: &Workspace,
    collection: &str,
    id: &str,
) -> (Option<RecordCover>, Option<String>) {
    let row = workspace
        .query_view(collection, &ViewQuery::default(), 0, 100)
        .unwrap()
        .rows
        .into_iter()
        .find(|row| row.id == id)
        .unwrap();
    (row.cover, row.preview)
}

#[test]
fn a_cover_is_kept_in_the_record_and_shown_before_the_first_image() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let trips = collection(&workspace, &tree);
    let rome = record(&workspace, &trips, "Rom");
    let (picture, other) = (stored(&workspace, PICTURE), stored(&workspace, OTHER));
    workspace
        .save_updates(&rome, vec![image(&format!("attachment:{other}"))])
        .unwrap();
    workspace.flush_search_index();
    assert_eq!(
        in_view(&workspace, &trips, &rome),
        (None, Some(other.clone()))
    );

    // Set: there was none before; the record and its row in a view carry it at once.
    let before = workspace
        .set_record_cover(&rome, Some(cover(&picture, 30.0)))
        .unwrap();
    assert_eq!(before, None);
    let info = workspace.record_info(&rome).unwrap().unwrap();
    assert_eq!(info.cover, Some(cover(&picture, 30.0)));
    assert_eq!(
        in_view(&workspace, &trips, &rome),
        (Some(cover(&picture, 30.0)), Some(picture.clone()))
    );
    // The indexer reading the content again keeps the cover as the picture.
    workspace.flush_search_index();
    assert_eq!(in_view(&workspace, &trips, &rome).1, Some(picture.clone()));

    // Moved past the bottom: kept at the bottom; the cover before comes back for undo.
    let before = workspace
        .set_record_cover(&rome, Some(cover(&picture, 140.0)))
        .unwrap();
    assert_eq!(before, Some(cover(&picture, 30.0)));
    assert_eq!(
        workspace.record_info(&rome).unwrap().unwrap().cover,
        Some(cover(&picture, 100.0))
    );

    // Rebuilt from the documents, the record keeps it.
    workspace.rebuild_collections().unwrap();
    assert_eq!(
        in_view(&workspace, &trips, &rome),
        (Some(cover(&picture, 100.0)), Some(picture.clone()))
    );

    // Taken away: the first image of the content is the picture again.
    let before = workspace.set_record_cover(&rome, None).unwrap();
    assert_eq!(before, Some(cover(&picture, 100.0)));
    assert_eq!(in_view(&workspace, &trips, &rome), (None, Some(other)));
    workspace.close().unwrap();
}

#[test]
fn only_a_stored_picture_can_be_a_cover() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let trips = collection(&workspace, &tree);
    let rome = record(&workspace, &trips, "Rom");
    for url in [
        "https://example.com/bild.jpg",
        "attachment:abc",
        "attachment:../../etc/passwd",
        "",
    ] {
        let wrong = RecordCover {
            url: url.into(),
            y: 50.0,
        };
        let refused = workspace.set_record_cover(&rome, Some(wrong));
        assert!(
            matches!(refused, Err(CoreError::InvalidUpdate(_))),
            "{url}: {refused:?}"
        );
    }
    assert_eq!(workspace.record_info(&rome).unwrap().unwrap().cover, None);
    // A page is no record.
    let page = common::add_page(&workspace, &tree, "Seite", "Text");
    let picture = stored(&workspace, PICTURE);
    assert!(
        workspace
            .set_record_cover(&page, Some(cover(&picture, 50.0)))
            .is_err()
    );
    workspace.close().unwrap();
}

#[test]
fn copies_and_templates_keep_the_cover() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let trips = collection(&workspace, &tree);
    let rome = record(&workspace, &trips, "Rom");
    let picture = stored(&workspace, PICTURE);
    workspace
        .set_record_cover(&rome, Some(cover(&picture, 20.0)))
        .unwrap();

    let copy = |template: bool| {
        workspace
            .copy_record(
                &rome,
                RecordCopy {
                    title: "Rom (Kopie)".into(),
                    template,
                    content: Doc::new().transact_mut().encode_update_v1(),
                },
            )
            .unwrap()
    };
    let record_copy = copy(false);
    assert_eq!(record_copy.cover, Some(cover(&picture, 20.0)));
    assert_eq!(
        in_view(&workspace, &trips, &record_copy.id),
        (Some(cover(&picture, 20.0)), Some(picture.clone()))
    );
    let template = copy(true);
    assert_eq!(
        workspace.record_info(&template.id).unwrap().unwrap().cover,
        Some(cover(&picture, 20.0))
    );

    // The duplicate of the whole collection (NAV-14) too.
    let duplicate = collection(&workspace, &tree);
    let copies = workspace.copy_records_into(&trips, &duplicate).unwrap();
    let rome_copy = copies.iter().find(|copy| copy.source_id == rome).unwrap();
    assert_eq!(
        in_view(&workspace, &duplicate, &rome_copy.id),
        (Some(cover(&picture, 20.0)), Some(picture))
    );
    workspace.close().unwrap();
}

#[test]
fn the_picture_of_a_cover_counts_as_used() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let trips = collection(&workspace, &tree);
    let rome = record(&workspace, &trips, "Rom");
    let (on_record, on_page) = (stored(&workspace, PICTURE), stored(&workspace, OTHER));
    workspace
        .set_record_cover(&rome, Some(cover(&on_record, 50.0)))
        .unwrap();
    // A page keeps its cover in the page tree, as the app writes it.
    let page = common::add_page(&workspace, &tree, "Seite", "Text");
    common::save_tree(
        &workspace,
        tree.set_cover(&page, &format!("attachment:{on_page}")),
    );
    let report = workspace.scan_attachments(None, NOW).unwrap();
    assert_eq!((report.due, report.waiting), (0, 0));

    // Taken away from the record, its picture waits like any image removed from a page.
    workspace.set_record_cover(&rome, None).unwrap();
    let report = workspace.scan_attachments(None, NOW).unwrap();
    assert_eq!((report.due, report.waiting), (0, 1));
    workspace.close().unwrap();
}
