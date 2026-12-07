//! Workspace start-up sequence (roadmap M1-9): lock, recovery, journal replay, round trip.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::backup::{BackupReason, BackupStore};
use notiz_core::journal::{Journal, SaveOutcome};
use notiz_core::update_log::DocKind;
use notiz_core::workspace::{DATABASE_FILE, Workspace};
use notiz_core::{CoreError, ErrorKind, db};
use yrs::updates::decoder::Decode;
use yrs::{Doc, GetString, Text, Transact, Update};

fn updates(count: usize) -> Vec<Vec<u8>> {
    let doc = Doc::with_client_id(1);
    let text = doc.get_or_insert_text("t");
    (0..count)
        .map(|index| {
            let mut txn = doc.transact_mut();
            text.push(&mut txn, &(index % 10).to_string());
            txn.encode_update_v1()
        })
        .collect()
}

fn text_of(state: &[u8]) -> String {
    let doc = Doc::new();
    let text = doc.get_or_insert_text("t");
    let mut txn = doc.transact_mut();
    txn.apply_update(Update::decode_v1(state).unwrap()).unwrap();
    text.get_string(&txn)
}

#[test]
fn create_save_load_round_trip_survives_reopen() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    let workspace = Workspace::open(&folder, &journals).unwrap();
    let doc_id = workspace.create_doc(DocKind::Page).unwrap();
    for update in updates(12) {
        let outcome = workspace.save_updates(&doc_id, vec![update]).unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }));
    }
    assert_eq!(
        text_of(&workspace.load_state(&doc_id).unwrap()),
        "012345678901"
    );
    workspace.close().unwrap();

    let reopened = Workspace::open(&folder, &journals).unwrap();
    assert_eq!(
        text_of(&reopened.load_state(&doc_id).unwrap()),
        "012345678901"
    );
}

// BH-SAVE-10: a second instance must not open the same workspace for writing.
#[test]
fn second_instance_is_refused_until_the_first_closes() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    let first = Workspace::open(&folder, &journals).unwrap();
    let second = Workspace::open(&folder, &journals);
    assert!(matches!(second, Err(CoreError::WorkspaceInUse)));
    assert_eq!(
        second.err().map(|error| error.kind()),
        Some(ErrorKind::Locked)
    );
    first.close().unwrap();
    Workspace::open(&folder, &journals).unwrap();
}

#[test]
fn damaged_database_is_restored_automatically_on_open() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    let doc_id = {
        let workspace = Workspace::open(&folder, &journals).unwrap();
        let doc_id = workspace.create_doc(DocKind::Page).unwrap();
        workspace.save_updates(&doc_id, updates(5)).unwrap();
        workspace.close().unwrap();
        doc_id
    };
    let database = folder.join(DATABASE_FILE);
    BackupStore::new(folder.join("backups"))
        .create(&db::open_reader(&database).unwrap(), BackupReason::Regular)
        .unwrap();
    std::fs::write(&database, b"definitely not a database").unwrap();

    let workspace = Workspace::open(&folder, &journals).unwrap();
    let report = workspace.startup_report().recovery.as_ref().unwrap();
    assert!(report.restored_backup.is_some());
    assert!(report.damaged_files.join(DATABASE_FILE).exists());
    assert_eq!(text_of(&workspace.load_state(&doc_id).unwrap()), "01234");
}

#[test]
fn journal_is_replayed_on_open() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    let (doc_id, workspace_id) = {
        let workspace = Workspace::open(&folder, &journals).unwrap();
        let doc_id = workspace.create_doc(DocKind::Page).unwrap();
        let id = workspace.workspace_id().to_owned();
        workspace.close().unwrap();
        (doc_id, id)
    };
    // As if the last session could only write to the journal.
    Journal::new(journals.join(format!("{workspace_id}.journal")))
        .append(&doc_id, "device", &updates(3))
        .unwrap();

    let workspace = Workspace::open(&folder, &journals).unwrap();
    assert_eq!(workspace.startup_report().replay.entries, 3);
    assert_eq!(text_of(&workspace.load_state(&doc_id).unwrap()), "012");
}

#[test]
fn clean_close_leaves_no_wal_file() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    for _ in 0..20 {
        let workspace = Workspace::open(&folder, &journals).unwrap();
        let doc_id = workspace.create_doc(DocKind::Page).unwrap();
        workspace.save_updates(&doc_id, updates(3)).unwrap();
        workspace.close().unwrap();
        let wal = folder.join(format!("{DATABASE_FILE}-wal"));
        assert!(
            !wal.exists(),
            "WAL must be checkpointed and removed on close"
        );
    }
}

// Review M1: a vanished database must not silently turn into an empty workspace.
#[test]
fn missing_database_is_restored_from_backup_instead_of_starting_empty() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    let doc_id = {
        let workspace = Workspace::open(&folder, &journals).unwrap();
        let doc_id = workspace.create_doc(DocKind::Page).unwrap();
        workspace.save_updates(&doc_id, updates(4)).unwrap();
        workspace.close().unwrap();
        doc_id
    };
    let database = folder.join(DATABASE_FILE);
    BackupStore::new(folder.join("backups"))
        .create(&db::open_reader(&database).unwrap(), BackupReason::Regular)
        .unwrap();
    std::fs::remove_file(&database).unwrap();

    let workspace = Workspace::open(&folder, &journals).unwrap();
    assert!(
        workspace
            .startup_report()
            .restored_missing_database
            .is_some()
    );
    assert_eq!(text_of(&workspace.load_state(&doc_id).unwrap()), "0123");
}

#[test]
fn leftover_attachment_temp_files_are_removed_on_open() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    let hashed = folder.join("attachments").join("ab").join("cd");
    std::fs::create_dir_all(&hashed).unwrap();
    std::fs::write(hashed.join(".notiz-tmp-77-0"), b"half").unwrap();
    // This process's own temp files may belong to a write in progress: they stay.
    let own = format!(".notiz-tmp-{}-0", std::process::id());
    std::fs::write(hashed.join(&own), b"busy").unwrap();
    let workspace = Workspace::open(&folder, &journals).unwrap();
    // The cleanup runs in the background; closing waits for it.
    workspace.close().unwrap();
    assert!(!hashed.join(".notiz-tmp-77-0").exists());
    assert!(hashed.join(&own).exists());
}

// M2-7: a backup on quit is only taken when something changed since the newest backup.
#[test]
fn backup_on_quit_only_when_something_changed() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    let workspace = Workspace::open(&folder, &journals).unwrap();
    let doc_id = workspace.create_doc(DocKind::Page).unwrap();
    workspace.save_updates(&doc_id, updates(3)).unwrap();
    assert_eq!(workspace.latest_backup_at().unwrap(), None);

    let first = workspace.backup_if_changed().unwrap();
    assert!(first.is_some());
    // The status bar shows the time of the newest backup (OFF-12).
    assert_eq!(
        workspace.latest_backup_at().unwrap(),
        first.as_ref().map(|entry| entry.created_at)
    );
    assert!(
        workspace.backup_if_changed().unwrap().is_none(),
        "nothing changed"
    );

    workspace
        .save_updates(&doc_id, updates(4)[3..].to_vec())
        .unwrap();
    let second = workspace.backup_if_changed().unwrap().unwrap();
    assert!(second.change_counter > first.unwrap().change_counter);
}

#[test]
fn attachments_are_stored_byte_for_byte_with_their_type() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    let workspace = Workspace::open(&folder, &journals).unwrap();
    // Arbitrary bytes, including what an image re-encoder would change.
    let image: Vec<u8> = (0..=255u8).rev().cycle().take(70_000).collect();

    let first = workspace
        .put_attachment(&image, "image/png", Some("Foto.png"))
        .unwrap();
    let again = workspace
        .put_attachment(&image, "image/png", Some("Kopie.png"))
        .unwrap();
    assert_eq!(first, again, "same content, same attachment");
    assert_eq!(first.hash, notiz_core::attachments::sha256_hex(&image));
    assert_eq!(first.size, image.len() as u64);

    let (mime, bytes) = workspace.attachment(&first.hash).unwrap();
    assert_eq!(mime, "image/png");
    assert_eq!(bytes, image, "never re-encoded");
    workspace.close().unwrap();

    // Durable: the row and the file survive a restart; the first name is kept.
    let workspace = Workspace::open(&folder, &journals).unwrap();
    assert_eq!(workspace.attachment(&first.hash).unwrap().1, image);
    workspace.close().unwrap();
    let conn = db::open_reader(&folder.join(DATABASE_FILE)).unwrap();
    let (rows, name): (i64, String) = conn
        .query_row(
            "SELECT COUNT(*), MAX(original_name) FROM attachment",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!((rows, name.as_str()), (1, "Foto.png"));
}

#[test]
fn attachment_requests_with_bad_or_unknown_hashes_fail_cleanly() {
    let dir = tempfile::tempdir().unwrap();
    let workspace = Workspace::open(&dir.path().join("ws"), &dir.path().join("journal")).unwrap();
    assert!(matches!(
        workspace.attachment("../../etc/passwd"),
        Err(CoreError::InvalidAttachmentId(_))
    ));
    let unknown = "0".repeat(64);
    assert!(matches!(
        workspace.attachment(&unknown),
        Err(CoreError::AttachmentNotFound(_))
    ));
    workspace.close().unwrap();
}

#[test]
fn attachment_name_and_type_are_kept_to_sensible_lengths() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    let workspace = Workspace::open(&folder, &journals).unwrap();
    let name = "ä".repeat(1000);
    let mime = "x".repeat(1000);
    let info = workspace
        .put_attachment(b"bytes", &mime, Some(&name))
        .unwrap();
    assert_eq!(
        workspace.attachment(&info.hash).unwrap().0.chars().count(),
        127
    );
    workspace.close().unwrap();
    let conn = db::open_reader(&folder.join(DATABASE_FILE)).unwrap();
    let stored: String = conn
        .query_row("SELECT original_name FROM attachment", [], |row| row.get(0))
        .unwrap();
    assert_eq!(stored.chars().count(), 255);
}

#[test]
fn the_id_of_a_closed_workspace_is_read_without_changing_its_folder() {
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path().join("anderer");
    let workspace =
        notiz_core::workspace::Workspace::open(&folder, &dir.path().join("journal")).unwrap();
    let id = workspace.workspace_id().to_owned();
    workspace.close().unwrap();
    let names = |dir: &std::path::Path| {
        let mut names: Vec<_> = std::fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        names.sort();
        names
    };
    let before = names(&folder);
    let database = folder.join(notiz_core::workspace::DATABASE_FILE);
    let bytes = std::fs::read(&database).unwrap();

    assert_eq!(
        notiz_core::db::workspace_id_of(&database).unwrap(),
        Some(id)
    );
    // Nothing was added next to it (no WAL index) and the file is unchanged.
    assert_eq!(names(&folder), before);
    assert_eq!(std::fs::read(&database).unwrap(), bytes);
    // No database, no id.
    assert_eq!(
        notiz_core::db::workspace_id_of(&dir.path().join("fehlt.sqlite")).unwrap(),
        None
    );
}
