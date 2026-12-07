//! Attachments nothing refers to any more (roadmap M6-3, ARCHITECTURE §5.1, D-67): noted by a
//! scan, offered for deletion after 90 days, never while a page, a version or a backup uses them.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::Path;
use std::time::{Duration, SystemTime};

use notiz_core::cleanup::UNUSED_FOR_MS;
use notiz_core::opening;
use notiz_core::previews;
use notiz_core::snapshot::SnapshotKind;
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use yrs::types::xml::{Xml, XmlFragment};
use yrs::{Doc, ReadTxn, Transact, XmlElementPrelim};

mod common;

const DAY: i64 = 24 * 60 * 60 * 1000;
const NOW: i64 = 1_800_000_000_000;
const IMAGE: &[u8] = b"\x89PNG kleines Bild";

/// A page document with one image block, kept so that the image can be removed again.
struct Page {
    id: String,
    doc: Doc,
}

impl Page {
    fn with_image(workspace: &Workspace, hash: &str) -> Page {
        let id = workspace.create_doc(DocKind::Page).unwrap();
        let doc = Doc::new();
        let fragment = doc.get_or_insert_xml_fragment(notiz_core::crdt_text::CONTENT_FRAGMENT);
        let update = {
            let mut txn = doc.transact_mut();
            let group = fragment.push_back(&mut txn, XmlElementPrelim::empty("blockGroup"));
            let container = group.push_back(&mut txn, XmlElementPrelim::empty("blockContainer"));
            let image = container.push_back(&mut txn, XmlElementPrelim::empty("image"));
            image.insert_attribute(&mut txn, "url", format!("attachment:{hash}"));
            image.insert_attribute(&mut txn, "name", "Bild.png");
            txn.encode_update_v1()
        };
        workspace.save_updates(&id, vec![update]).unwrap();
        Page { id, doc }
    }

    /// Removes the image block (as deleting it in the editor does).
    fn remove_image(&self, workspace: &Workspace) {
        let before = self.doc.transact().state_vector();
        let fragment = self
            .doc
            .get_or_insert_xml_fragment(notiz_core::crdt_text::CONTENT_FRAGMENT);
        {
            let mut txn = self.doc.transact_mut();
            fragment.remove_range(&mut txn, 0, 1);
        }
        let update = self.doc.transact().encode_state_as_update_v1(&before);
        workspace.save_updates(&self.id, vec![update]).unwrap();
    }
}

fn stored(workspace: &Workspace) -> String {
    workspace
        .put_attachment(IMAGE, "image/png", Some("Bild.png"))
        .unwrap()
        .hash
}

fn file_exists(workspace: &Workspace, hash: &str) -> bool {
    workspace.attachments().path_of(hash).unwrap().exists()
}

#[test]
fn an_attachment_in_use_is_never_offered() {
    let (_dir, workspace) = common::open();
    let hash = stored(&workspace);
    Page::with_image(&workspace, &hash);
    let report = workspace.scan_attachments(None, NOW).unwrap();
    assert_eq!((report.due, report.waiting), (0, 0));
    assert_eq!(report.scanned_at, Some(NOW));
    workspace
        .delete_unused_attachments(None, NOW + 200 * DAY)
        .unwrap();
    assert!(file_exists(&workspace, &hash));
    workspace.close().unwrap();
}

#[test]
fn a_removed_image_waits_90_days_then_can_be_deleted() {
    let (_dir, workspace) = common::open();
    let hash = stored(&workspace);
    let page = Page::with_image(&workspace, &hash);
    page.remove_image(&workspace);

    let report = workspace.scan_attachments(None, NOW).unwrap();
    assert_eq!((report.due, report.waiting), (0, 1));
    assert_eq!(report.waiting_bytes, IMAGE.len() as i64);
    // Too early: nothing is deleted.
    let deleted = workspace
        .delete_unused_attachments(None, NOW + DAY)
        .unwrap();
    assert_eq!(deleted.files, 0);
    assert!(file_exists(&workspace, &hash));

    let later = NOW + UNUSED_FOR_MS + DAY;
    let report = workspace.scan_attachments(None, later).unwrap();
    assert_eq!((report.due, report.due_bytes), (1, IMAGE.len() as i64));
    let deleted = workspace.delete_unused_attachments(None, later).unwrap();
    assert_eq!((deleted.files, deleted.bytes), (1, IMAGE.len() as i64));
    assert!(!file_exists(&workspace, &hash));
    assert!(workspace.attachment_details(&hash).unwrap().is_none());
    assert_eq!(workspace.unused_attachments(later).unwrap().due, 0);
    workspace.close().unwrap();
}

#[test]
fn a_version_keeps_its_images() {
    let (_dir, workspace) = common::open();
    let hash = stored(&workspace);
    let page = Page::with_image(&workspace, &hash);
    workspace
        .create_version(&page.id, SnapshotKind::Named, Some("Mit Bild"))
        .unwrap();
    page.remove_image(&workspace);
    let report = workspace.scan_attachments(None, NOW).unwrap();
    assert_eq!((report.due, report.waiting), (0, 0));
    workspace.close().unwrap();
}

#[test]
fn a_kept_backup_keeps_its_images_and_is_read_only_once() {
    let (dir, workspace) = common::open();
    let hash = stored(&workspace);
    let page = Page::with_image(&workspace, &hash);
    workspace.backup_if_changed().unwrap().unwrap();
    page.remove_image(&workspace);
    let cache = dir.path().join("backup-refs");
    let report = workspace.scan_attachments(Some(&cache), NOW).unwrap();
    assert_eq!((report.due, report.waiting), (0, 0));
    // What the backup refers to is kept, named by its checksum.
    let cached: Vec<_> = std::fs::read_dir(&cache).unwrap().collect();
    assert_eq!(cached.len(), 1);
    workspace
        .delete_unused_attachments(Some(&cache), NOW + 200 * DAY)
        .unwrap();
    assert!(file_exists(&workspace, &hash));
    workspace.close().unwrap();
}

#[test]
fn a_backup_that_cannot_be_read_stops_the_scan() {
    let (_dir, workspace) = common::open();
    let hash = stored(&workspace);
    let page = Page::with_image(&workspace, &hash);
    let backup = workspace.backup_if_changed().unwrap().unwrap();
    page.remove_image(&workspace);
    let path = workspace.dir().join("backups").join(&backup.file);
    let mut permissions = std::fs::metadata(&path).unwrap().permissions();
    #[allow(clippy::permissions_set_readonly_false)]
    permissions.set_readonly(false);
    std::fs::set_permissions(&path, permissions).unwrap();
    std::fs::write(&path, b"kein SQLite").unwrap();

    assert!(workspace.scan_attachments(None, NOW).is_err());
    assert!(
        workspace
            .unused_attachments(NOW)
            .unwrap()
            .scanned_at
            .is_none()
    );
    assert!(
        workspace
            .delete_unused_attachments(None, NOW + 200 * DAY)
            .is_err()
    );
    assert!(file_exists(&workspace, &hash));
    workspace.close().unwrap();
}

#[test]
fn storing_the_same_content_again_puts_it_back_in_use() {
    let (_dir, workspace) = common::open();
    let hash = stored(&workspace);
    Page::with_image(&workspace, &hash).remove_image(&workspace);
    workspace.scan_attachments(None, NOW).unwrap();
    assert_eq!(workspace.unused_attachments(NOW).unwrap().waiting, 1);
    stored(&workspace);
    assert_eq!(workspace.unused_attachments(NOW).unwrap().waiting, 0);
    workspace.close().unwrap();
}

#[test]
fn content_stored_again_after_a_cleanup_comes_back() {
    let (_dir, workspace) = common::open();
    let hash = stored(&workspace);
    Page::with_image(&workspace, &hash).remove_image(&workspace);
    workspace.scan_attachments(None, NOW).unwrap();
    let later = NOW + UNUSED_FOR_MS + DAY;
    assert_eq!(
        workspace
            .delete_unused_attachments(None, later)
            .unwrap()
            .files,
        1
    );
    assert!(!file_exists(&workspace, &hash));
    // The same file inserted again (e.g. dropped once more): stored anew, with its row.
    stored(&workspace);
    assert!(workspace.attachments().verify(&hash).unwrap());
    assert!(workspace.attachment_details(&hash).unwrap().is_some());
    workspace.close().unwrap();
}

// Used again without being inserted again (pasting a copied image block refers to the stored file):
// the scan right before deleting sees it, whatever the last scan noted.
#[test]
fn an_image_used_again_since_the_last_scan_is_kept() {
    let (_dir, workspace) = common::open();
    let hash = stored(&workspace);
    Page::with_image(&workspace, &hash).remove_image(&workspace);
    workspace.scan_attachments(None, NOW).unwrap();
    Page::with_image(&workspace, &hash);
    let later = NOW + UNUSED_FOR_MS + DAY;
    assert_eq!(
        workspace
            .delete_unused_attachments(None, later)
            .unwrap()
            .files,
        0
    );
    assert!(file_exists(&workspace, &hash));
    assert_eq!(workspace.unused_attachments(later).unwrap().due, 0);
    workspace.close().unwrap();
}

fn age(path: &Path, days: u64) {
    let readonly = std::fs::metadata(path).unwrap().permissions().readonly();
    let mut permissions = std::fs::metadata(path).unwrap().permissions();
    #[allow(clippy::permissions_set_readonly_false)]
    permissions.set_readonly(false);
    std::fs::set_permissions(path, permissions.clone()).unwrap();
    let file = std::fs::OpenOptions::new().write(true).open(path).unwrap();
    file.set_modified(SystemTime::now() - Duration::from_secs(days * 24 * 60 * 60))
        .unwrap();
    drop(file);
    permissions.set_readonly(readonly);
    std::fs::set_permissions(path, permissions).unwrap();
}

#[test]
fn old_copies_for_opening_go_unless_someone_changed_them() {
    let (dir, workspace) = common::open();
    let folder = dir.path().join("opened");
    let old = workspace
        .put_attachment(b"alt", "text/plain", None)
        .unwrap()
        .hash;
    let fresh = workspace
        .put_attachment(b"neu", "text/plain", None)
        .unwrap()
        .hash;
    let changed = workspace
        .put_attachment(b"original", "text/plain", None)
        .unwrap()
        .hash;
    let old_copy =
        opening::prepare_copy(workspace.attachments(), &old, "alt.txt", &folder).unwrap();
    let fresh_copy =
        opening::prepare_copy(workspace.attachments(), &fresh, "neu.txt", &folder).unwrap();
    let changed_copy =
        opening::prepare_copy(workspace.attachments(), &changed, "bearbeitet.txt", &folder)
            .unwrap();
    let mut permissions = std::fs::metadata(&changed_copy).unwrap().permissions();
    #[allow(clippy::permissions_set_readonly_false)]
    permissions.set_readonly(false);
    std::fs::set_permissions(&changed_copy, permissions).unwrap();
    std::fs::write(&changed_copy, b"meine Notizen").unwrap();
    age(&old_copy, 10);
    age(&changed_copy, 10);

    assert_eq!(opening::tidy(&folder, opening::COPIES_KEPT_FOR).unwrap(), 1);
    assert!(!old_copy.exists() && !old_copy.parent().unwrap().exists());
    assert!(fresh_copy.exists());
    assert_eq!(std::fs::read(&changed_copy).unwrap(), b"meine Notizen");
    workspace.close().unwrap();
}

#[test]
fn previews_not_shown_for_a_long_time_go() {
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path().join("previews");
    std::fs::create_dir_all(&folder).unwrap();
    let (old, fresh) = (folder.join("a-1600-v1.jpg"), folder.join("b-1600-v1.jpg"));
    std::fs::write(&old, b"alt").unwrap();
    std::fs::write(&fresh, b"neu").unwrap();
    age(&old, 100);
    assert_eq!(
        previews::tidy(&folder, previews::PREVIEWS_KEPT_FOR).unwrap(),
        1
    );
    assert!(!old.exists() && fresh.exists());
}
