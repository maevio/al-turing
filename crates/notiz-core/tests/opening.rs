//! Opening attachments with the system's apps (roadmap M6-1, MED-02, D-65): a read-only copy with
//! the original name, never outside its folder, never overwriting a changed copy.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::attachments::AttachmentStore;
use notiz_core::opening::{is_risky, prepare_copy};

fn store_with(bytes: &[u8]) -> (tempfile::TempDir, AttachmentStore, String) {
    let dir = tempfile::tempdir().unwrap();
    let store = AttachmentStore::new(dir.path().join("attachments"));
    let hash = store.put(bytes).unwrap().hash;
    (dir, store, hash)
}

#[test]
fn the_copy_has_the_name_and_exact_bytes_and_is_read_only() {
    let content = b"%PDF-1.7 Rechnung";
    let (dir, store, hash) = store_with(content);
    let folder = dir.path().join("opened");
    let copy = prepare_copy(&store, &hash, "Rechnung März.pdf", &folder).unwrap();
    assert_eq!(copy.file_name().unwrap(), "Rechnung März.pdf");
    assert!(copy.starts_with(&folder));
    assert_eq!(std::fs::read(&copy).unwrap(), content);
    assert!(std::fs::metadata(&copy).unwrap().permissions().readonly());
    // Asked again: the same copy.
    assert_eq!(
        prepare_copy(&store, &hash, "Rechnung März.pdf", &folder).unwrap(),
        copy
    );
}

#[test]
fn a_name_never_leads_out_of_the_folder() {
    let (dir, store, hash) = store_with(b"inhalt");
    let folder = dir.path().join("opened");
    for name in [
        "../../böse.txt",
        "/etc/passwd",
        "a\\..\\..\\b.txt",
        "..",
        "",
    ] {
        let copy = prepare_copy(&store, &hash, name, &folder).unwrap();
        assert!(copy.starts_with(&folder), "{name:?} → {}", copy.display());
        assert_eq!(copy.parent().unwrap().parent().unwrap(), folder);
    }
}

#[test]
fn a_changed_copy_is_kept_and_a_new_one_is_written() {
    let (dir, store, hash) = store_with(b"original");
    let folder = dir.path().join("opened");
    let first = prepare_copy(&store, &hash, "Notiz.txt", &folder).unwrap();
    // Someone made the copy writable and changed it.
    let mut permissions = std::fs::metadata(&first).unwrap().permissions();
    #[allow(clippy::permissions_set_readonly_false)]
    permissions.set_readonly(false);
    std::fs::set_permissions(&first, permissions).unwrap();
    std::fs::write(&first, b"bearbeitet").unwrap();

    let second = prepare_copy(&store, &hash, "Notiz.txt", &folder).unwrap();
    assert_ne!(second, first);
    assert_eq!(std::fs::read(&first).unwrap(), b"bearbeitet");
    assert_eq!(std::fs::read(&second).unwrap(), b"original");
}

#[test]
fn a_damaged_attachment_is_not_handed_out() {
    let (dir, store, hash) = store_with(b"original");
    let stored = store.path_of(&hash).unwrap();
    let mut permissions = std::fs::metadata(&stored).unwrap().permissions();
    #[allow(clippy::permissions_set_readonly_false)]
    permissions.set_readonly(false);
    std::fs::set_permissions(&stored, permissions).unwrap();
    std::fs::write(&stored, "verfälscht").unwrap();
    assert!(prepare_copy(&store, &hash, "x.txt", &dir.path().join("opened")).is_err());
}

#[test]
fn files_that_run_programs_are_recognized() {
    for name in [
        "Installer.app",
        "start.command",
        "SETUP.EXE",
        "skript.sh",
        "tool.ps1",
        "verknüpfung.lnk",
        "trick.pdf.command",
        "punkte.command.",
        "Hilfe.chm",
        "treiber.inf",
        "addin.xll",
    ] {
        assert!(is_risky(name), "{name}");
    }
    for name in [
        "Rechnung.pdf",
        "Bild.PNG",
        "notizen.txt",
        "README",
        "archiv.zip",
        "seite.html",
    ] {
        assert!(!is_risky(name), "{name}");
    }
}
