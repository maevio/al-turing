//! Attachment store on disk (roadmap M1-5, MED-03).

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fs;

use notiz_core::CoreError;
use notiz_core::attachments::{self, AttachmentStore};
use notiz_core::db;

#[test]
fn stores_bytes_unchanged_and_only_once() {
    let dir = tempfile::tempdir().unwrap();
    let store = AttachmentStore::new(dir.path().join("attachments"));
    let image: Vec<u8> = (0..=255u8).cycle().take(300_000).collect();

    let first = store.put(&image).unwrap();
    let second = store.put(&image).unwrap();
    assert_eq!(first, second);
    assert_eq!(store.get(&first.hash).unwrap(), image);

    let files: Vec<_> = walk(&dir.path().join("attachments"));
    assert_eq!(
        files.len(),
        1,
        "identical content is stored once: {files:?}"
    );
}

#[test]
fn detects_a_damaged_file_and_repairs_it_on_the_next_put() {
    let dir = tempfile::tempdir().unwrap();
    let store = AttachmentStore::new(dir.path());
    let info = store.put(b"original bytes").unwrap();
    let path = store.path_of(&info.hash).unwrap();

    fs::write(&path, b"flipped bytes!").unwrap();
    assert!(matches!(
        store.get(&info.hash),
        Err(CoreError::CorruptAttachment(_))
    ));
    assert!(!store.verify(&info.hash).unwrap());

    store.put(b"original bytes").unwrap();
    assert_eq!(store.get(&info.hash).unwrap(), b"original bytes");
}

#[test]
fn missing_attachment_is_reported() {
    let dir = tempfile::tempdir().unwrap();
    let store = AttachmentStore::new(dir.path());
    let hash = attachments::sha256_hex(b"never stored");
    assert!(matches!(
        store.get(&hash),
        Err(CoreError::AttachmentNotFound(_))
    ));
}

#[test]
fn records_attachment_in_the_database_once() {
    let dir = tempfile::tempdir().unwrap();
    let conn = db::open(&dir.path().join("w.sqlite")).unwrap();
    let store = AttachmentStore::new(dir.path().join("attachments"));
    let info = store.put(b"%PDF-1.7 ...").unwrap();
    attachments::record(&conn, &info, "application/pdf", Some("Rechnung.pdf")).unwrap();
    attachments::record(&conn, &info, "application/pdf", Some("Rechnung.pdf")).unwrap();
    let (count, size): (i64, i64) = conn
        .query_row(
            "SELECT count(*), max(size) FROM attachment WHERE hash = ?1",
            [&info.hash],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!((count, size), (1, 12));
}

fn walk(directory: &std::path::Path) -> Vec<std::path::PathBuf> {
    let mut files = Vec::new();
    for entry in fs::read_dir(directory).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            files.extend(walk(&path));
        } else {
            files.push(path);
        }
    }
    files
}
