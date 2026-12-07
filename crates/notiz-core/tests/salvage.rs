//! Rescue from a damaged database (roadmap M5-10, R-25, D-64): after the newest backup was put in
//! place, everything still readable in the damaged file is merged in; unreadable pages are named.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;

use notiz_core::crdt_text;
use notiz_core::journal::Journal;
use notiz_core::workspace::{DATABASE_FILE, StartCheck, Workspace};

mod common;

use common::{Tree, add_page, damage_document, damage_header, page_text, paragraph_after};

struct Setup {
    _dir: tempfile::TempDir,
    folder: PathBuf,
    journals: PathBuf,
    a: String,
    b: String,
    b_state: Vec<u8>,
    b_at_backup: Vec<u8>,
    workspace_id: String,
    tree_id: String,
}

/// Pages A and B; optionally a backup; then larger changes to both (A's first, so that some
/// database pages hold only A's data). Closed afterwards, which also stores a version of each.
fn two_pages(with_backup: bool) -> Setup {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    let workspace = Workspace::open(&folder, &journals).unwrap();
    let tree = Tree::new();
    let a = add_page(&workspace, &tree, "Seite A", "A vor dem Backup");
    let b = add_page(&workspace, &tree, "Seite B", "B vor dem Backup");
    if with_backup {
        workspace.backup_if_changed().unwrap().unwrap();
    }
    let b_at_backup = workspace.load_state(&b).unwrap();
    for (page, marker) in [(&a, "AAAA-neu"), (&b, "BBBB-neu")] {
        for round in 0..6 {
            let text = format!("{marker} {round} {}", "x".repeat(1500));
            workspace
                .save_updates(page, vec![page_text(&text)])
                .unwrap();
        }
    }
    let b_state = workspace.load_state(&b).unwrap();
    let setup = Setup {
        workspace_id: workspace.workspace_id().to_owned(),
        tree_id: workspace.workspace_doc_id().to_owned(),
        _dir: dir,
        folder,
        journals,
        a,
        b,
        b_state,
        b_at_backup,
    };
    workspace.close().unwrap();
    setup
}

fn text(workspace: &Workspace, page: &str) -> String {
    crdt_text::page_content(&workspace.load_state(page).unwrap())
        .unwrap()
        .text
}

#[test]
fn changes_since_the_backup_are_taken_over_from_the_damaged_file() {
    let setup = two_pages(true);
    // A save kept in the journal that builds on B's newest state (R-25): on the backup's state
    // alone it cannot be shown.
    let journaled = paragraph_after(&setup.b_state, "BBBB-neu 5", "Aus dem Journal");
    let backup_only = yrs::merge_updates_v1([setup.b_at_backup.as_slice(), &journaled]).unwrap();
    assert!(
        !crdt_text::page_content(&backup_only)
            .unwrap()
            .text
            .contains("Aus dem Journal")
    );
    Journal::new(
        setup
            .journals
            .join(format!("{}.journal", setup.workspace_id)),
    )
    .append(&setup.b, "dieses-geraet", &[journaled])
    .unwrap();
    damage_document(&setup.folder.join(DATABASE_FILE), &setup.a);

    let workspace =
        Workspace::open_with(&setup.folder, &setup.journals, StartCheck::First).unwrap();
    let report = workspace.startup_report();
    assert!(report.recovery.as_ref().unwrap().restored_backup.is_some());
    let salvage = report.salvage.as_ref().unwrap();
    assert_eq!(salvage.pages, 1, "{salvage:?}");
    assert!(
        salvage.failed.is_none() && !salvage.tree_unreadable,
        "{salvage:?}"
    );
    assert_eq!(salvage.unreadable.len(), 1, "{salvage:?}");
    assert_eq!(salvage.unreadable[0].id, setup.a);
    assert_eq!(salvage.unreadable[0].title.as_deref(), Some("Seite A"));

    let b = text(&workspace, &setup.b);
    for line in ["B vor dem Backup", "BBBB-neu 5", "Aus dem Journal"] {
        assert!(b.contains(line), "missing {line:?}");
    }
    // A is unreadable in the damaged file: it keeps the backup's state.
    let a = text(&workspace, &setup.a);
    assert!(
        a.contains("A vor dem Backup") && !a.contains("AAAA-neu"),
        "{a}"
    );
    workspace.close().unwrap();
}

#[test]
fn without_a_backup_the_readable_documents_and_the_identity_are_kept() {
    let setup = two_pages(false);
    damage_document(&setup.folder.join(DATABASE_FILE), &setup.a);

    let workspace =
        Workspace::open_with(&setup.folder, &setup.journals, StartCheck::First).unwrap();
    let report = workspace.startup_report();
    assert!(report.recovery.as_ref().unwrap().restored_backup.is_none());
    let salvage = report.salvage.as_ref().unwrap();
    assert_eq!(salvage.pages, 1, "{salvage:?}");
    assert_eq!(salvage.unreadable.len(), 1);
    // Same workspace (its journal is found again), same page tree.
    assert_eq!(workspace.workspace_id(), setup.workspace_id);
    assert_eq!(workspace.workspace_doc_id(), setup.tree_id);
    assert!(text(&workspace, &setup.b).contains("BBBB-neu 5"));
    workspace.close().unwrap();
}

#[test]
fn a_file_without_a_readable_schema_is_reported_once() {
    let setup = two_pages(true);
    damage_header(&setup.folder.join(DATABASE_FILE));

    let workspace =
        Workspace::open_with(&setup.folder, &setup.journals, StartCheck::First).unwrap();
    let salvage = workspace.startup_report().salvage.clone().unwrap();
    assert!(salvage.failed.is_some(), "{salvage:?}");
    assert!(salvage.unreadable.is_empty() && salvage.pages == 0);
    assert!(text(&workspace, &setup.b).contains("B vor dem Backup"));
    workspace.close().unwrap();
}
