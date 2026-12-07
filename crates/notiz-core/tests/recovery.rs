//! Startup check, damaged databases and full disks (roadmap M1-7): DS-T05, DS-T06.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::backup::{BackupReason, BackupStore};
use notiz_core::update_log::{self, DocKind};
use notiz_core::{CoreError, ErrorKind, db, recovery};
use rusqlite::Connection;
use yrs::{Doc, Text, Transact};

mod common;

fn updates(client_id: u64, count: usize) -> Vec<Vec<u8>> {
    let doc = Doc::with_client_id(client_id);
    let text = doc.get_or_insert_text("t");
    (0..count)
        .map(|index| {
            let mut txn = doc.transact_mut();
            text.push(&mut txn, &format!("{index:04}-"));
            txn.encode_update_v1()
        })
        .collect()
}

fn count_updates(conn: &Connection) -> i64 {
    conn.query_row("SELECT count(*) FROM doc_update", [], |row| row.get(0))
        .unwrap()
}

// DS-T05: when the database is full, the error is reported as such, nothing partial is stored,
// and writing works again once there is space.
#[test]
fn full_database_reports_disk_full_and_recovers() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = db::open(&dir.path().join("w.sqlite")).unwrap();
    update_log::create_doc(&conn, "d", DocKind::Page).unwrap();
    let all = updates(1, 400);
    update_log::append(&mut conn, "d", &all[..5], "x").unwrap();

    let pages: i64 = conn
        .query_row("PRAGMA page_count", [], |row| row.get(0))
        .unwrap();
    conn.pragma_update(None, "max_page_count", pages).unwrap();

    let mut stored = count_updates(&conn);
    let mut failure = None;
    for chunk in all[5..].chunks(20) {
        match update_log::append(&mut conn, "d", chunk, "x") {
            Ok(_) => stored = count_updates(&conn),
            Err(error) => {
                failure = Some(error);
                break;
            }
        }
    }
    let error = failure.expect("the size limit must be hit");
    assert_eq!(error.kind(), ErrorKind::DiskFull, "{error}");
    assert_eq!(
        count_updates(&conn),
        stored,
        "a failed batch stores nothing"
    );

    conn.pragma_update(None, "max_page_count", 1_000_000)
        .unwrap();
    update_log::append(&mut conn, "d", &all[300..310], "x").unwrap();
    assert_eq!(count_updates(&conn), stored + 10);
}

// DS-T06: a damaged database is detected on start, moved aside (never deleted) and replaced by the
// newest valid backup.
#[test]
fn damaged_database_is_detected_and_restored_from_backup() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let store = BackupStore::new(dir.path().join("backups"));
    let all = updates(1, 60);
    let at_backup = {
        let mut conn = db::open(&path).unwrap();
        update_log::create_doc(&conn, "d", DocKind::Page).unwrap();
        update_log::append(&mut conn, "d", &all[..40], "x").unwrap();
        store
            .create(&db::open_reader(&path).unwrap(), BackupReason::Regular)
            .unwrap();
        update_log::append(&mut conn, "d", &all[40..], "x").unwrap();
        update_log::load_state(&conn, "d").unwrap();
        let reader = db::open_reader(&path).unwrap();
        let backup_state = {
            let entry = &store.list().unwrap()[0];
            let backup = Connection::open(store.path_of(entry).unwrap()).unwrap();
            update_log::load_state(&backup, "d").unwrap()
        };
        drop(reader);
        backup_state
    };

    common::damage_table(&path, "doc_update");
    let error = db::open(&path).unwrap_err();
    assert_eq!(error.kind(), ErrorKind::Damaged, "{error}");
    assert!(matches!(error, CoreError::DatabaseDamaged(_)));

    let report =
        recovery::restore_latest_backup(&path, &store, &dir.path().join("recovered")).unwrap();
    assert!(report.restored_backup.is_some());
    assert!(
        report.damaged_files.join("workspace.sqlite").exists(),
        "the damaged file is kept"
    );

    let conn = db::open(&path).unwrap();
    assert_eq!(update_log::load_state(&conn, "d").unwrap(), at_backup);
    assert!(db::integrity_check(&conn).unwrap().is_empty());
}

#[test]
fn without_a_valid_backup_the_damaged_file_is_still_kept() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    {
        let mut conn = db::open(&path).unwrap();
        update_log::create_doc(&conn, "d", DocKind::Page).unwrap();
        update_log::append(&mut conn, "d", &updates(1, 50), "x").unwrap();
    }
    common::damage_table(&path, "doc_update");
    let store = BackupStore::new(dir.path().join("backups"));
    let report =
        recovery::restore_latest_backup(&path, &store, &dir.path().join("recovered")).unwrap();
    assert!(report.restored_backup.is_none());
    assert!(report.damaged_files.join("workspace.sqlite").exists());
    assert!(!path.exists());
    // The app can start with an empty workspace again.
    db::open(&path).unwrap();
}

#[cfg(unix)]
#[test]
fn read_only_database_is_reported_as_permission_problem() {
    // Only here: on Windows the test does not exist, and an unused import would fail the lint.
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    drop(db::open(&path).unwrap());
    fs::set_permissions(&path, fs::Permissions::from_mode(0o444)).unwrap();
    fs::set_permissions(dir.path(), fs::Permissions::from_mode(0o555)).unwrap();
    let result = db::open(&path);
    fs::set_permissions(dir.path(), fs::Permissions::from_mode(0o755)).unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
    let error = result.unwrap_err();
    assert_eq!(error.kind(), ErrorKind::PermissionDenied, "{error}");
}
