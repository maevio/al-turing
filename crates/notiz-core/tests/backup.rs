//! Backups on real files (roadmap M1-6): DS-T07, consistency while writing, damage detection,
//! pre-migration backup (OFF-13) and rotation.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fs;
use std::path::Path;

use notiz_core::backup::{self, BackupReason, BackupStore};
use notiz_core::update_log::{self, DocKind};
use notiz_core::{CoreError, db, migrations, writer};
use rusqlite::Connection;
use yrs::{Doc, Text, Transact};

fn updates(client_id: u64, count: usize) -> Vec<Vec<u8>> {
    let doc = Doc::with_client_id(client_id);
    let text = doc.get_or_insert_text("t");
    (0..count)
        .map(|index| {
            let mut txn = doc.transact_mut();
            text.push(&mut txn, &(index % 10).to_string());
            txn.encode_update_v1()
        })
        .collect()
}

fn workspace() -> (tempfile::TempDir, std::path::PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    (dir, path)
}

fn state(path: &Path) -> Vec<u8> {
    let conn = db::open_reader(path).unwrap();
    update_log::load_state(&conn, "d").unwrap()
}

// DS-T07: backup, change, restore → content as at backup time; the changed state is kept aside.
#[test]
fn backup_and_restore_round_trip() {
    let (dir, path) = workspace();
    let all = updates(1, 30);
    {
        let mut conn = db::open(&path).unwrap();
        update_log::create_doc(&conn, "d", DocKind::Page).unwrap();
        update_log::append(&mut conn, "d", &all[..20], "x").unwrap();
    }
    let at_backup = state(&path);
    let store = BackupStore::new(dir.path().join("backups"));
    let entry = store
        .create(&db::open_reader(&path).unwrap(), BackupReason::Regular)
        .unwrap();
    assert_eq!((entry.documents, entry.updates), (1, 20));

    {
        let mut conn = db::open(&path).unwrap();
        update_log::append(&mut conn, "d", &all[20..], "x").unwrap();
    }
    let changed = state(&path);
    assert_ne!(changed, at_backup);

    let safety = backup::restore(&store, &entry, &path, &dir.path().join("recovered")).unwrap();
    assert_eq!(state(&path), at_backup);
    let safety_conn = Connection::open(&safety).unwrap();
    assert_eq!(update_log::load_state(&safety_conn, "d").unwrap(), changed);
    // The restored workspace opens normally again.
    db::open(&path).unwrap();
}

#[test]
fn backup_while_writing_is_consistent() {
    let (dir, path) = workspace();
    let conn = db::open(&path).unwrap();
    let (writer, _thread) = writer::start(conn).unwrap();
    writer
        .run(|conn| update_log::create_doc(conn, "d", DocKind::Page))
        .unwrap();
    let background = {
        let writer = writer.clone();
        std::thread::spawn(move || {
            for update in updates(2, 200) {
                writer
                    .run(move |conn| update_log::append(conn, "d", &[update], "x"))
                    .unwrap();
            }
        })
    };
    let store = BackupStore::new(dir.path().join("backups"));
    let reader = db::open_reader(&path).unwrap();
    for _ in 0..5 {
        let entry = store.create(&reader, BackupReason::Regular).unwrap();
        store.verify(&entry).unwrap();
    }
    background.join().unwrap();
    assert_eq!(store.list().unwrap().len(), 5);
}

#[test]
fn damaged_backup_is_detected_and_never_restored() {
    let (dir, path) = workspace();
    {
        let mut conn = db::open(&path).unwrap();
        update_log::create_doc(&conn, "d", DocKind::Page).unwrap();
        update_log::append(&mut conn, "d", &updates(1, 5), "x").unwrap();
    }
    let store = BackupStore::new(dir.path().join("backups"));
    let entry = store
        .create(&db::open_reader(&path).unwrap(), BackupReason::Regular)
        .unwrap();
    let backup_path = store.path_of(&entry).unwrap();
    let mut bytes = fs::read(&backup_path).unwrap();
    let middle = bytes.len() / 2;
    bytes[middle] ^= 0xff;
    fs::write(&backup_path, bytes).unwrap();

    let before = fs::read(&path).unwrap();
    let result = backup::restore(&store, &entry, &path, &dir.path().join("recovered"));
    assert!(matches!(result, Err(CoreError::CorruptBackup(_))));
    assert_eq!(fs::read(&path).unwrap(), before, "database untouched");
}

#[test]
fn unfinished_backup_files_are_never_listed() {
    let (dir, path) = workspace();
    drop(db::open(&path).unwrap());
    let backups = dir.path().join("backups");
    fs::create_dir_all(&backups).unwrap();
    fs::write(backups.join(".notiz-tmp-backup-999"), b"half a backup").unwrap();
    fs::write(
        backups.join("2026-01-01_00-00-00-000.sqlite"),
        b"not in the manifest",
    )
    .unwrap();
    let store = BackupStore::new(&backups);
    assert!(store.list().unwrap().is_empty());
    store
        .create(&db::open_reader(&path).unwrap(), BackupReason::Regular)
        .unwrap();
    assert_eq!(store.list().unwrap().len(), 1);
    assert!(
        !backups.join(".notiz-tmp-backup-999").exists(),
        "temp leftover removed"
    );
}

// OFF-13: opening a workspace with an older schema backs it up before migrating.
#[test]
fn backup_before_migration() {
    let (dir, path) = workspace();
    {
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(migrations::MIGRATIONS[0].sql).unwrap();
        conn.pragma_update(None, "user_version", 1).unwrap();
    }
    let conn = db::open(&path).unwrap();
    assert_eq!(
        migrations::schema_version(&conn).unwrap(),
        migrations::latest_version()
    );
    let store = BackupStore::new(dir.path().join("backups"));
    let list = store.list().unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].reason, BackupReason::PreMigration);
    assert_eq!(list[0].schema_version, 1);
    store.verify(&list[0]).unwrap();
    // A fresh or current workspace does not get one.
    drop(conn);
    drop(db::open(&path).unwrap());
    assert_eq!(store.list().unwrap().len(), 1);
}

#[test]
fn rotation_deletes_files_and_manifest_entries() {
    let (dir, path) = workspace();
    drop(db::open(&path).unwrap());
    let store = BackupStore::new(dir.path().join("backups"));
    let reader = db::open_reader(&path).unwrap();
    let first = store.create(&reader, BackupReason::Regular).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(5));
    let second = store.create(&reader, BackupReason::Regular).unwrap();
    // Two hours later both are in one past hour bucket; only the newer one stays.
    let removed = store
        .rotate(second.created_at + 2 * 60 * 60 * 1000)
        .unwrap();
    if first.created_at / 3_600_000 == second.created_at / 3_600_000 {
        assert_eq!(removed, vec![first.file.clone()]);
        assert!(!store.path_of(&first).unwrap().exists());
    }
    assert_eq!(store.list().unwrap().last().unwrap().file, second.file);
}
