//! Changes by other programs while the app runs (roadmap M5-6, BH-SAVE-09, OFF-07), with a real
//! second process: one that writes into the database, and one that replaces the file the way a
//! sync service does. Nothing may be overwritten silently; both states end up together.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::Path;
use std::process::Command;

use notiz_core::crdt_text;
use notiz_core::update_log;
use notiz_core::workspace::{DATABASE_FILE, Workspace};
use rusqlite::Connection;

mod common;

use common::{Tree, add_page, page_text};

/// "write|<database>|<document>" or "replace|<database>|<new file>".
const CHILD_ENV: &str = "NOTIZ_OUTSIDE_CHILD";

/// The second process. Does nothing when run as an ordinary test.
#[test]
fn outside_child() {
    let Ok(task) = std::env::var(CHILD_ENV) else {
        return;
    };
    let parts: Vec<&str> = task.split('|').collect();
    match parts.as_slice() {
        ["write", database, doc] => {
            let mut conn = Connection::open(database).unwrap();
            conn.busy_timeout(std::time::Duration::from_secs(5))
                .unwrap();
            update_log::append(
                &mut conn,
                doc,
                &[page_text("Von außen geschrieben")],
                "anderes-programm",
            )
            .unwrap();
        }
        ["replace", database, new_file] => {
            // Like a sync service: the new version is written next to it and renamed over it.
            let temp = Path::new(database).with_extension("sync-temp");
            std::fs::copy(new_file, &temp).unwrap();
            std::fs::rename(&temp, database).unwrap();
        }
        _ => panic!("unknown task {task}"),
    }
}

fn run_child(task: &str) {
    let status = Command::new(std::env::current_exe().unwrap())
        .args([
            "--exact",
            "outside_child",
            "--nocapture",
            "--test-threads=1",
        ])
        .env(CHILD_ENV, task)
        .status()
        .unwrap();
    assert!(status.success(), "second process failed");
}

fn text(workspace: &Workspace, page: &str) -> String {
    crdt_text::page_content(&workspace.load_state(page).unwrap())
        .unwrap()
        .text
}

#[test]
fn another_process_writing_is_noticed_and_nothing_is_lost() {
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path().join("ws");
    let workspace = Workspace::open(&folder, &dir.path().join("journal")).unwrap();
    let page = add_page(&workspace, &Tree::new(), "Notiz", "Eigener Text");
    assert!(!workspace.check_outside_changes().written);

    let database = folder.join(DATABASE_FILE);
    run_child(&format!("write|{}|{page}", database.display()));
    let change = workspace.check_outside_changes();
    assert!(change.written && !change.replaced, "{change:?}");
    let both = text(&workspace, &page);
    assert!(both.contains("Eigener Text") && both.contains("Von außen geschrieben"));

    // Our own writes go on as usual and do not count as outside ones.
    workspace.acknowledge_outside_writes();
    workspace
        .save_updates(&page, vec![page_text("Weiter geschrieben")])
        .unwrap();
    assert!(!workspace.check_outside_changes().written);
    workspace.close().unwrap();
}

// Only where an open file can be replaced: Windows refuses to replace the database while SQLite has
// it open (no delete sharing), so a sync service gets "access denied" there and leaves a conflict
// copy instead – the case cannot happen while the app runs.
#[cfg(unix)]
#[test]
fn a_replaced_file_is_noticed_and_both_states_are_merged() {
    // Here, not at the top: on Windows this test does not exist and the lint would find them unused.
    use notiz_core::journal::SaveOutcome;
    use notiz_core::update_log::DocKind;

    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    let workspace = Workspace::open(&folder, &journals).unwrap();
    let tree = Tree::new();
    let page = add_page(&workspace, &tree, "Plan", "Stand vor der Kopie");

    // The other device's copy: the same workspace with a change of its own and a new page.
    let theirs = dir.path().join("theirs.sqlite");
    workspace.save_own_state(&theirs).unwrap();
    {
        let mut conn = Connection::open(&theirs).unwrap();
        update_log::append(
            &mut conn,
            &page,
            &[page_text("Vom anderen Gerät")],
            "anderes-geraet",
        )
        .unwrap();
        update_log::create_doc(&conn, "fremde-seite", DocKind::Page).unwrap();
        update_log::append(
            &mut conn,
            "fremde-seite",
            &[page_text("Nur dort")],
            "anderes-geraet",
        )
        .unwrap();
        let tree_id = workspace.workspace_doc_id().to_owned();
        let other_tree = Tree::new();
        update_log::append(
            &mut conn,
            &tree_id,
            &[other_tree.set_title("fremde-seite", "Fremde Seite")],
            "anderes-geraet",
        )
        .unwrap();
    }
    // Meanwhile this app goes on writing.
    workspace
        .save_updates(&page, vec![page_text("Eigene Änderung")])
        .unwrap();

    run_child(&format!(
        "replace|{}|{}",
        folder.join(DATABASE_FILE).display(),
        theirs.display()
    ));

    // Writing on would go into the detached old file: refused, kept in the journal instead.
    let outcome = workspace
        .save_updates(&page, vec![page_text("Nach dem Ersetzen")])
        .unwrap();
    assert!(
        matches!(outcome, SaveOutcome::Journaled { .. }),
        "{outcome:?}"
    );
    assert!(workspace.check_outside_changes().replaced);

    let (reopened, recovered) = workspace.reopen_after_replacement(&journals).unwrap();
    let merged = text(&reopened, &page);
    for line in [
        "Stand vor der Kopie",
        "Vom anderen Gerät",
        "Eigene Änderung",
        "Nach dem Ersetzen",
    ] {
        assert!(merged.contains(line), "missing {line:?} in {merged:?}");
    }
    assert_eq!(text(&reopened, "fremde-seite"), "Nur dort");
    assert_eq!(recovered.merge.merged, 1, "{recovered:?}");
    assert!(!reopened.check_outside_changes().replaced);

    // The own state is kept as it was, on its own.
    let own = Connection::open(&recovered.own_copy).unwrap();
    let own_text = crdt_text::page_content(&update_log::load_state(&own, &page).unwrap())
        .unwrap()
        .text;
    assert!(own_text.contains("Eigene Änderung") && !own_text.contains("Vom anderen Gerät"));
    // Our log files were moved next to the copy, not left to be read with the new file.
    assert!(own_log_kept(&folder));
    reopened.close().unwrap();
}

/// The old log file lies in `recovered/` next to the own copy.
#[cfg(unix)]
fn own_log_kept(folder: &Path) -> bool {
    std::fs::read_dir(folder.join("recovered"))
        .unwrap()
        .any(|entry| {
            entry
                .unwrap()
                .file_name()
                .to_string_lossy()
                .ends_with("-wal")
        })
}
