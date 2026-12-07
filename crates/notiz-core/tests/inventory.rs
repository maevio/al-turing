//! Checking the whole workspace on request (OFF-06, DS-08, D-128): the database in full and every
//! attachment against its name; a report, nothing repaired.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::attachments::AttachmentStore;
use notiz_core::inventory;
use notiz_core::workspace::{DATABASE_FILE, Workspace};
use rusqlite::{Connection, OpenFlags};
use yrs::types::xml::{Xml, XmlFragment};
use yrs::{Doc, Transact, XmlElementPrelim};

mod common;
use common::{Tree, add_page, damage_table};

const NOW: i64 = 1_800_000_000_000;
const IMAGE: &[u8] = b"\x89PNG kleines Bild";
const NOTES: &[u8] = b"Notizen als Text";

/// An image block pointing at `hash`, as an update for the page.
fn image_block(hash: &str) -> Vec<u8> {
    let doc = Doc::new();
    let fragment = doc.get_or_insert_xml_fragment(notiz_core::crdt_text::CONTENT_FRAGMENT);
    let mut txn = doc.transact_mut();
    let group = fragment.push_back(&mut txn, XmlElementPrelim::empty("blockGroup"));
    let container = group.push_back(&mut txn, XmlElementPrelim::empty("blockContainer"));
    let image = container.push_back(&mut txn, XmlElementPrelim::empty("image"));
    image.insert_attribute(&mut txn, "url", format!("attachment:{hash}"));
    txn.encode_update_v1()
}

/// A page titled `title` that shows the attachment stored from `bytes`; returns page and hash.
fn page_with_attachment(workspace: &Workspace, title: &str, bytes: &[u8]) -> (String, String) {
    let hash = workspace
        .put_attachment(bytes, "image/png", Some("Bild.png"))
        .unwrap()
        .hash;
    let page = add_page(workspace, &Tree::new(), title, "Text");
    workspace
        .save_updates(&page, vec![image_block(&hash)])
        .unwrap();
    // Titles reach the page table through the indexer; here at once.
    workspace.rebuild_page_projection().unwrap();
    (page, hash)
}

#[test]
fn a_sound_workspace_reports_nothing_and_counts_what_it_read() {
    let (_dir, workspace) = common::open();
    page_with_attachment(&workspace, "Reise", IMAGE);
    workspace
        .put_attachment(NOTES, "text/plain", Some("notizen.txt"))
        .unwrap();
    let report = workspace.check_inventory(NOW).unwrap();
    assert!(report.is_sound(), "{report:?}");
    assert_eq!(report.attachments_checked, 2);
    assert_eq!(report.attachment_bytes, (IMAGE.len() + NOTES.len()) as u64);
    assert_eq!(report.checked_at, NOW);
    workspace.close().unwrap();
}

#[test]
fn a_changed_attachment_is_reported_with_the_page_using_it_and_left_alone() {
    let (_dir, workspace) = common::open();
    let (page, hash) = page_with_attachment(&workspace, "Reise", IMAGE);
    let path = workspace.attachments().path_of(&hash).unwrap();
    std::fs::write(&path, b"\x89PNG verfaelscht").unwrap();

    let report = workspace.check_inventory(NOW).unwrap();
    assert!(!report.is_sound());
    assert!(report.database_problems.is_empty());
    assert!(report.missing.is_empty());
    assert_eq!(report.damaged.len(), 1);
    let damaged = &report.damaged[0];
    assert_eq!(damaged.hash, hash);
    assert_eq!(damaged.name.as_deref(), Some("Bild.png"));
    assert_eq!(damaged.pages.len(), 1);
    assert_eq!(
        (
            damaged.pages[0].id.as_str(),
            damaged.pages[0].title.as_str()
        ),
        (page.as_str(), "Reise")
    );
    // Only a report: the file stays as it is.
    assert_eq!(std::fs::read(&path).unwrap(), b"\x89PNG verfaelscht");
    workspace.close().unwrap();
}

#[test]
fn a_missing_attachment_is_reported_also_when_only_a_page_names_it() {
    let (_dir, workspace) = common::open();
    let (_, hash) = page_with_attachment(&workspace, "Reise", IMAGE);
    std::fs::remove_file(workspace.attachments().path_of(&hash).unwrap()).unwrap();
    // A page pointing at content the table never had (e.g. pasted from another workspace).
    let unknown = notiz_core::attachments::sha256_hex(b"nie gespeichert");
    let other = add_page(&workspace, &Tree::new(), "Fremd", "Text");
    workspace
        .save_updates(&other, vec![image_block(&unknown)])
        .unwrap();
    workspace.rebuild_page_projection().unwrap();

    let report = workspace.check_inventory(NOW).unwrap();
    let mut missing: Vec<_> = report
        .missing
        .iter()
        .map(|problem| (problem.hash.clone(), problem.pages.len()))
        .collect();
    missing.sort();
    let mut expected = vec![(hash, 1), (unknown, 1)];
    expected.sort();
    assert_eq!(missing, expected);
    assert!(report.damaged.is_empty());
    assert_eq!(report.attachments_checked, 0);
    workspace.close().unwrap();
}

#[test]
fn damage_in_the_database_is_reported_instead_of_failing() {
    let (dir, workspace) = common::open();
    page_with_attachment(&workspace, "Reise", IMAGE);
    workspace.close().unwrap();
    let folder = dir.path().join("ws");
    let database = folder.join(DATABASE_FILE);
    damage_table(&database, "page");

    let conn = Connection::open_with_flags(&database, OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
    let store = AttachmentStore::new(folder.join("attachments"));
    let report = inventory::check(&conn, &store, NOW).unwrap();
    assert!(!report.database_problems.is_empty());
    assert!(report.database_problems.len() <= inventory::MAX_DATABASE_LINES);
}

/// Not a regular test: how long the check takes for an existing workspace folder, opened read-only
/// (`NOTIZ_INVENTORY_DIR=<folder> cargo test --release --test inventory -- --ignored --nocapture`).
#[test]
#[ignore = "benchmark; needs NOTIZ_INVENTORY_DIR"]
fn benchmark_existing_workspace() {
    let folder = std::path::PathBuf::from(std::env::var("NOTIZ_INVENTORY_DIR").unwrap());
    let conn =
        Connection::open_with_flags(folder.join(DATABASE_FILE), OpenFlags::SQLITE_OPEN_READ_ONLY)
            .unwrap();
    let store = AttachmentStore::new(folder.join("attachments"));
    let started = std::time::Instant::now();
    let report = inventory::check(&conn, &store, NOW).unwrap();
    println!(
        "check: {} ms, {} attachments ({} MB), sound: {}",
        started.elapsed().as_millis(),
        report.attachments_checked,
        report.attachment_bytes / 1024 / 1024,
        report.is_sound()
    );
}
