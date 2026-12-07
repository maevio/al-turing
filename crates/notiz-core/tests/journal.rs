//! Emergency journal (roadmap M1-8): DS-T19.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fs;

use notiz_core::journal::{self, Journal, SaveOutcome};
use notiz_core::update_log::{self, DocKind};
use notiz_core::{CoreError, ErrorKind, db, writer};
use yrs::updates::decoder::Decode;
use yrs::{Doc, GetString, Text, Transact, Update};

fn updates(count: usize) -> Vec<Vec<u8>> {
    let doc = Doc::with_client_id(1);
    let text = doc.get_or_insert_text("t");
    (0..count)
        .map(|index| {
            let mut txn = doc.transact_mut();
            // Long entries fill the size-limited database quickly.
            text.push(&mut txn, &format!("[{index:04}{}]", "x".repeat(500)));
            txn.encode_update_v1()
        })
        .collect()
}

fn expected_text(updates: &[Vec<u8>]) -> String {
    let doc = Doc::new();
    let text = doc.get_or_insert_text("t");
    {
        let mut txn = doc.transact_mut();
        for update in updates {
            txn.apply_update(Update::decode_v1(update).unwrap())
                .unwrap();
        }
    }
    text.get_string(&doc.transact())
}

fn text_in_database(path: &std::path::Path) -> String {
    let conn = db::open_reader(path).unwrap();
    let doc = update_log::load_doc(&conn, "d").unwrap();
    let text = doc.get_or_insert_text("t");
    text.get_string(&doc.transact())
}

// DS-T19: database not writable → emergency journal → restart → everything replayed, journal empty,
// no duplicates in the document even if replay happens twice.
#[test]
fn journal_rescues_updates_when_the_database_is_full() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let journal = Journal::new(dir.path().join("second-location").join("w.journal"));
    let all = updates(300);

    {
        let conn = db::open(&path).unwrap();
        update_log::create_doc(&conn, "d", DocKind::Page).unwrap();
        let pages: i64 = conn
            .query_row("PRAGMA page_count", [], |row| row.get(0))
            .unwrap();
        conn.pragma_update(None, "max_page_count", pages + 2)
            .unwrap();
        let (writer, thread) = writer::start(conn).unwrap();

        let mut journaled = 0;
        for update in &all {
            match journal::save(&writer, &journal, "d", vec![update.clone()], "device").unwrap() {
                SaveOutcome::Saved { .. } => {}
                SaveOutcome::Journaled { error } => {
                    assert_eq!(error.kind(), ErrorKind::DiskFull);
                    journaled += 1;
                }
            }
        }
        assert!(
            journaled > 100,
            "most updates must have gone to the journal ({journaled})"
        );
        drop(writer);
        thread.join().unwrap();
    }
    assert!(!journal.is_empty().unwrap());

    // Restart with enough space: the journal is replayed.
    let mut conn = db::open(&path).unwrap();
    let journal_copy = fs::read(journal.path()).unwrap();
    let report = journal::replay(&mut conn, &journal).unwrap();
    assert!(report.entries > 100);
    assert_eq!(report.documents, 1);
    assert!(journal.is_empty().unwrap());
    drop(conn);
    assert_eq!(text_in_database(&path), expected_text(&all));

    // A crash between commit and clearing replays the same entries again: still no duplicates.
    fs::write(journal.path(), journal_copy).unwrap();
    let mut conn = db::open(&path).unwrap();
    journal::replay(&mut conn, &journal).unwrap();
    drop(conn);
    assert_eq!(text_in_database(&path), expected_text(&all));
    println!("DS-T19: {} updates rescued via the journal", report.entries);
}

#[test]
fn torn_tail_is_ignored_and_cleared() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let journal = Journal::new(dir.path().join("w.journal"));
    let all = updates(3);
    journal.append("d", "device", &all).unwrap();
    let mut bytes = fs::read(journal.path()).unwrap();
    bytes.extend_from_slice(&[7, 0, 0, 0, b'h', b'a']); // a record cut off by a crash
    fs::write(journal.path(), bytes).unwrap();

    let mut conn = db::open(&path).unwrap();
    let report = journal::replay(&mut conn, &journal).unwrap();
    assert_eq!(report.entries, 3);
    assert_eq!(report.ignored_bytes, 6);
    // The document did not exist in this database: it is created instead of losing the content.
    assert_eq!(report.created_documents, vec!["d".to_string()]);
    assert!(journal.is_empty().unwrap());
    drop(conn);
    assert_eq!(text_in_database(&path), expected_text(&all));
}

#[test]
fn a_rescued_document_keeps_its_kind_for_export_and_search() {
    use yrs::{Any, Map};
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let journal = Journal::new(dir.path().join("w.journal"));
    let update = |root: &str| {
        let doc = Doc::new();
        let map = doc.get_or_insert_map(root);
        let mut txn = doc.transact_mut();
        map.insert(&mut txn, "k", Any::from("v"));
        txn.encode_update_v1()
    };
    journal
        .append("leinwand", "device", &[update("elements")])
        .unwrap();
    journal
        .append("sammlung", "device", &[update("properties")])
        .unwrap();
    journal.append("seite", "device", &updates(1)).unwrap();

    let mut conn = db::open(&path).unwrap();
    journal::replay(&mut conn, &journal).unwrap();
    let kind = |id: &str| -> String {
        conn.query_row("SELECT kind FROM doc WHERE id = ?1", [id], |row| row.get(0))
            .unwrap()
    };
    assert_eq!(kind("leinwand"), "canvas");
    assert_eq!(kind("sammlung"), "database");
    assert_eq!(kind("seite"), "page");
}

#[test]
fn invalid_updates_are_rejected_not_journaled() {
    let dir = tempfile::tempdir().unwrap();
    let conn = db::open(&dir.path().join("w.sqlite")).unwrap();
    update_log::create_doc(&conn, "d", DocKind::Page).unwrap();
    let (writer, _thread) = writer::start(conn).unwrap();
    let journal = Journal::new(dir.path().join("w.journal"));
    let result = journal::save(&writer, &journal, "d", vec![vec![0xff, 0xff]], "device");
    assert!(matches!(result, Err(CoreError::InvalidUpdate(_))));
    assert!(journal.is_empty().unwrap());
}
