//! The integrity check at start runs in the background (roadmap M5-9, D-63, PF-01). Writes wait for
//! its result; damage it finds leads to the same recovery as a start with the check first (DS-T06).

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};

use notiz_core::crdt_text;
use notiz_core::integrity::IntegrityStatus;
use notiz_core::journal::{Journal, SaveOutcome};
use notiz_core::workspace::{DATABASE_FILE, Workspace};
use notiz_core::{CoreError, ErrorKind};

mod common;

use common::{Tree, add_page, damage_table, page_text};

struct Place {
    _dir: tempfile::TempDir,
    folder: PathBuf,
    journals: PathBuf,
}

fn place() -> Place {
    let dir = tempfile::tempdir().unwrap();
    Place {
        folder: dir.path().join("ws"),
        journals: dir.path().join("journal"),
        _dir: dir,
    }
}

fn text(workspace: &Workspace, page: &str) -> String {
    crdt_text::page_content(&workspace.load_state(page).unwrap())
        .unwrap()
        .text
}

/// A workspace with one page, backed up, then changed once more and closed.
fn backed_up_page(place: &Place) -> (String, String) {
    let workspace = Workspace::open(&place.folder, &place.journals).unwrap();
    let page = add_page(&workspace, &Tree::new(), "Plan", "Vor dem Backup");
    workspace.backup_if_changed().unwrap().unwrap();
    workspace
        .save_updates(&page, vec![page_text("Nach dem Backup")])
        .unwrap();
    let workspace_id = workspace.workspace_id().to_owned();
    workspace.close().unwrap();
    (page, workspace_id)
}

fn damaged_files(folder: &Path) -> bool {
    std::fs::read_dir(folder.join("recovered"))
        .unwrap()
        .any(|entry| entry.unwrap().path().join(DATABASE_FILE).exists())
}

#[test]
fn a_new_workspace_is_checked_before_it_is_set_up() {
    let place = place();
    let workspace = Workspace::open(&place.folder, &place.journals).unwrap();
    assert_eq!(workspace.integrity().status(), IntegrityStatus::Passed);
    workspace.close().unwrap();
}

#[test]
fn writes_wait_for_the_check_and_then_go_through() {
    let place = place();
    let (page, _) = backed_up_page(&place);
    let workspace = Workspace::open(&place.folder, &place.journals).unwrap();
    // Saved right away: held back until the check passed, then written (not journaled).
    let outcome = workspace
        .save_updates(&page, vec![page_text("Gleich nach dem Start")])
        .unwrap();
    assert!(matches!(outcome, SaveOutcome::Saved { .. }), "{outcome:?}");
    assert_eq!(workspace.integrity().status(), IntegrityStatus::Passed);
    assert!(workspace.take_startup_notice().is_none());
    workspace.close().unwrap();
}

#[test]
fn closing_right_after_the_start_ends_the_check() {
    let place = place();
    backed_up_page(&place);
    let workspace = Workspace::open(&place.folder, &place.journals).unwrap();
    let check = workspace.integrity();
    workspace.close().unwrap();
    assert_ne!(check.status(), IntegrityStatus::Pending);
}

// DS-T06 with the check in the background: the app opens, nothing is written into the damaged file,
// saves go to the journal, and reopening restores the newest backup and takes the saves over.
#[test]
fn damage_found_after_a_quick_start_is_recovered_without_losing_saves() {
    let place = place();
    let (page, _) = backed_up_page(&place);
    damage_table(&place.folder.join(DATABASE_FILE), "doc_update");

    let workspace = Workspace::open(&place.folder, &place.journals).unwrap();
    assert!(workspace.startup_report().recovery.is_none());
    let error = workspace.integrity().wait().unwrap_err();
    assert_eq!(error.kind(), ErrorKind::Damaged, "{error}");
    let outcome = workspace
        .save_updates(&page, vec![page_text("Während der Prüfung")])
        .unwrap();
    assert!(
        matches!(outcome, SaveOutcome::Journaled { .. }),
        "{outcome:?}"
    );

    let reopened = workspace.reopen_after_damage(&place.journals).unwrap();
    let report = reopened.startup_report();
    let recovery = report.recovery.as_ref().unwrap();
    assert!(recovery.restored_backup.is_some());
    assert_eq!(report.replay.entries, 1);
    assert!(damaged_files(&place.folder), "the damaged file is kept");
    let now = text(&reopened, &page);
    assert!(
        now.contains("Vor dem Backup") && now.contains("Während der Prüfung"),
        "{now}"
    );
    // Newer than the backup, but still readable in the damaged file (the version stored at close):
    // taken over (M5-10).
    assert!(now.contains("Nach dem Backup"), "{now}");
    assert_eq!(report.salvage.as_ref().unwrap().pages, 1);
    assert_eq!(reopened.integrity().status(), IntegrityStatus::Passed);
    // The window is told once.
    assert!(reopened.take_startup_notice().is_some());
    assert!(reopened.take_startup_notice().is_none());
    reopened.close().unwrap();
}

// A start that has to write (here: saves kept in the journal) checks first, as before.
#[test]
fn a_start_with_saves_in_the_journal_checks_first() {
    let place = place();
    let (page, workspace_id) = backed_up_page(&place);
    Journal::new(place.journals.join(format!("{workspace_id}.journal")))
        .append(&page, "anderes-geraet", &[page_text("Aus dem Journal")])
        .unwrap();
    damage_table(&place.folder.join(DATABASE_FILE), "doc_update");

    let workspace = Workspace::open(&place.folder, &place.journals).unwrap();
    assert!(workspace.startup_report().recovery.is_some());
    assert_eq!(workspace.integrity().status(), IntegrityStatus::Passed);
    assert!(text(&workspace, &page).contains("Aus dem Journal"));
    workspace.close().unwrap();
}

// Damage that shows while the start still reads (here: the settings table) is handled at once.
#[test]
fn damage_seen_while_opening_is_recovered_at_once() {
    let place = place();
    let (page, _) = backed_up_page(&place);
    damage_table(&place.folder.join(DATABASE_FILE), "meta");

    let workspace = Workspace::open(&place.folder, &place.journals).unwrap();
    assert!(workspace.startup_report().recovery.is_some());
    assert!(text(&workspace, &page).contains("Vor dem Backup"));
    workspace.close().unwrap();
}

// A check that could not run (e.g. a read error) is no proof of damage: no recovery from a backup,
// but its error counts as a storage problem, so saves go to the journal until the next start.
#[test]
fn a_check_that_could_not_run_is_a_storage_problem_not_damage() {
    let error = CoreError::IntegrityCheck("disk I/O error".into());
    assert_eq!(error.kind(), ErrorKind::Other);
}
