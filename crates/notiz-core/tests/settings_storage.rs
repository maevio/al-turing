//! Storage settings (roadmap M5-4, SET-01, SET-06, OFF-05): a second backup place, test-restoring
//! and restoring a backup, moving a workspace to another folder – nothing is ever lost on the way.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::crdt_text;
use notiz_core::error::CoreError;
use notiz_core::relocate::copy_closed_workspace;
use notiz_core::workspace::Workspace;

mod common;

use common::{Tree, add_page, page_text};

const IMAGE: &[u8] = &[7, 7, 7, 1, 2, 3];

fn text(workspace: &Workspace, page: &str) -> String {
    crdt_text::page_content(&workspace.load_state(page).unwrap())
        .unwrap()
        .text
}

#[test]
fn backups_are_copied_to_a_second_place_with_their_attachments() {
    let dir = tempfile::tempdir().unwrap();
    let workspace = Workspace::open(&dir.path().join("ws"), &dir.path().join("journal")).unwrap();
    add_page(&workspace, &Tree::new(), "Plan", "Erster Stand");
    let image = workspace
        .put_attachment(IMAGE, "image/png", Some("a.png"))
        .unwrap();
    let backup = workspace.backup_if_changed().unwrap().unwrap();

    let second = dir.path().join("zweiter-ort");
    let report = workspace.mirror_backups(&second).unwrap();
    assert!(report.backup);
    assert_eq!(report.attachments, 1);
    let copied = std::fs::read(second.join("backups").join(&backup.file)).unwrap();
    assert_eq!(notiz_core::attachments::sha256_hex(&copied), backup.sha256);
    assert!(
        second
            .join("attachments")
            .join(&image.hash[0..2])
            .join(&image.hash[2..4])
            .join(&image.hash)
            .exists()
    );
    // Nothing new: nothing copied again.
    let again = workspace.mirror_backups(&second).unwrap();
    assert!(!again.backup);
    assert_eq!(again.attachments, 0);
    workspace.close().unwrap();
}

#[test]
fn a_backup_is_test_restored_and_restored_with_the_state_before_kept() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    let workspace = Workspace::open(&folder, &journals).unwrap();
    let page = add_page(&workspace, &Tree::new(), "Plan", "Erster Stand");
    let image = workspace
        .put_attachment(IMAGE, "image/png", Some("a.png"))
        .unwrap();
    let first = workspace.backup_if_changed().unwrap().unwrap();
    workspace
        .save_updates(&page, vec![page_text("Zweiter Stand")])
        .unwrap();
    assert_eq!(workspace.verify_backup(&first.file).unwrap(), first);
    assert!(workspace.verify_backup("gibt-es-nicht.sqlite").is_err());
    // Restoring needs the workspace closed.
    assert!(matches!(
        Workspace::restore_backup(&folder, &first.file),
        Err(CoreError::WorkspaceInUse)
    ));
    workspace.close().unwrap();

    let kept = Workspace::restore_backup(&folder, &first.file).unwrap();
    let workspace = Workspace::open(&folder, &journals).unwrap();
    assert_eq!(text(&workspace, &page), "Erster Stand");
    // DS-T07: attachments live next to the database and are there after a restore, unchanged.
    assert_eq!(
        workspace.attachment(&image.hash).unwrap(),
        ("image/png".to_owned(), IMAGE.to_vec())
    );
    workspace.close().unwrap();
    // The state before the restore is in recovered/ and opens with the second stand.
    let rescued = dir.path().join("gerettet");
    std::fs::create_dir_all(&rescued).unwrap();
    std::fs::copy(&kept, rescued.join("workspace.sqlite")).unwrap();
    let before = Workspace::open(&rescued, &dir.path().join("journal2")).unwrap();
    assert!(text(&before, &page).contains("Zweiter Stand"));
    before.close().unwrap();
}

#[test]
fn moving_a_workspace_copies_everything_and_keeps_the_old_folder() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    let workspace = Workspace::open(&folder, &journals).unwrap();
    let page = add_page(&workspace, &Tree::new(), "Umzug", "Alles muss mit");
    let image = workspace.put_attachment(IMAGE, "image/png", None).unwrap();
    workspace.backup_if_changed().unwrap();
    let id = workspace.workspace_id().to_owned();
    workspace.close().unwrap();

    let target = dir.path().join("neu").join("Blattwerk");
    let report = copy_closed_workspace(&folder, &target).unwrap();
    assert!(report.files >= 4, "{report:?}");
    assert!(!target.join(".lock").exists());
    let moved = Workspace::open(&target, &journals).unwrap();
    assert_eq!(moved.workspace_id(), id);
    assert_eq!(text(&moved, &page), "Alles muss mit");
    assert_eq!(moved.attachment(&image.hash).unwrap().1, IMAGE);
    assert_eq!(moved.backups().unwrap().len(), 1);
    moved.close().unwrap();
    assert!(folder.join("workspace.sqlite").exists(), "old folder kept");

    // Never into a folder with files in it, never into the workspace itself.
    assert!(matches!(
        copy_closed_workspace(&folder, &target),
        Err(CoreError::Relocate(_))
    ));
    assert!(matches!(
        copy_closed_workspace(&folder, &folder.join("innen")),
        Err(CoreError::Relocate(_))
    ));
}

#[test]
fn a_new_workspace_gets_its_name_once() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("Beruf"), dir.path().join("journal"));
    let workspace = Workspace::open(&folder, &journals).unwrap();
    assert_eq!(workspace.name().unwrap(), None);
    assert!(workspace.init_meta("Beruf").unwrap());
    assert_eq!(workspace.name().unwrap().as_deref(), Some("Beruf"));
    // A workspace that has its fields keeps them (the app's own start does the same).
    assert!(!workspace.init_meta("Anders").unwrap());
    workspace.close().unwrap();
    let reopened = Workspace::open(&folder, &journals).unwrap();
    assert_eq!(reopened.name().unwrap().as_deref(), Some("Beruf"));
    reopened.close().unwrap();
}
