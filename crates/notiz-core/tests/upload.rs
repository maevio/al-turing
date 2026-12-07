//! Large attachments arriving in pieces (roadmap M6-4, D-68, R-27): stored byte for byte under
//! their hash without ever being held in memory as a whole; nothing left behind when cancelled.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::attachments::{AttachmentStore, sha256_hex};

mod common;

fn content(size: usize) -> Vec<u8> {
    (0..size).map(|index| (index * 31 % 251) as u8).collect()
}

fn files_in(folder: &std::path::Path) -> Vec<String> {
    let mut found = Vec::new();
    for entry in walk(folder) {
        found.push(entry.file_name().unwrap().to_string_lossy().into_owned());
    }
    found
}

fn walk(folder: &std::path::Path) -> Vec<std::path::PathBuf> {
    let mut out = Vec::new();
    for entry in std::fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            out.extend(walk(&path));
        } else {
            out.push(path);
        }
    }
    out
}

#[test]
fn pieces_become_one_file_under_its_hash() {
    let dir = tempfile::tempdir().unwrap();
    let store = AttachmentStore::new(dir.path().join("attachments"));
    let bytes = content(3 * 1024 * 1024 + 17);
    let mut upload = store.begin_upload().unwrap();
    for piece in bytes.chunks(1024 * 1024) {
        upload.append(piece).unwrap();
    }
    assert_eq!(upload.size(), bytes.len() as u64);
    let info = upload.finish().unwrap();
    assert_eq!(info.hash, sha256_hex(&bytes));
    assert_eq!(store.get(&info.hash).unwrap(), bytes);
    // Only the file itself is left: no temp file.
    assert_eq!(files_in(store.root()), vec![info.hash.clone()]);

    // The same content again is stored once.
    let mut again = store.begin_upload().unwrap();
    again.append(&bytes).unwrap();
    assert_eq!(again.finish().unwrap(), info);
    assert_eq!(files_in(store.root()).len(), 1);
}

#[test]
fn a_cancelled_upload_leaves_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let store = AttachmentStore::new(dir.path().join("attachments"));
    let mut upload = store.begin_upload().unwrap();
    upload.append(&content(4096)).unwrap();
    drop(upload);
    assert!(files_in(store.root()).is_empty());
}

#[test]
fn a_finished_upload_is_registered_in_the_workspace() {
    let (_dir, workspace) = common::open();
    let bytes = content(2 * 1024 * 1024);
    let mut upload = workspace.begin_upload().unwrap();
    for piece in bytes.chunks(700_000) {
        upload.append(piece).unwrap();
    }
    let info = workspace
        .finish_upload(upload, "video/mp4", Some("Urlaub.mp4"))
        .unwrap();
    let details = workspace.attachment_details(&info.hash).unwrap().unwrap();
    assert_eq!(
        (details.size, details.mime.as_str(), details.name.as_deref()),
        (bytes.len() as i64, "video/mp4", Some("Urlaub.mp4"))
    );
    assert_eq!(workspace.attachment(&info.hash).unwrap().1, bytes);
    workspace.close().unwrap();
}
