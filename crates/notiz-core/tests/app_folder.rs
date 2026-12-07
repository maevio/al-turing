//! Moving to a new app id (M22-2, DS-T46): the old app folder is copied once into the new one,
//! never moved; a workspace there opens with all its pages, stored paths follow, an interrupted
//! copy is finished on the next start, and a new folder that already holds data is left alone.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use notiz_core::app_folder::adopt_old_folder;
use notiz_core::calendar_sources::CalendarSource;
use notiz_core::crdt_text;
use notiz_core::settings::{KnownWorkspace, Settings};
use notiz_core::workspace::Workspace;

mod common;

use common::{Tree, add_page};

/// Every file below `dir` with its content, to compare folders.
fn files(dir: &Path) -> BTreeSet<(PathBuf, Vec<u8>)> {
    let mut found = BTreeSet::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(current) = stack.pop() {
        for entry in std::fs::read_dir(&current).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                stack.push(path);
            } else {
                let relative = path.strip_prefix(dir).unwrap().to_path_buf();
                found.insert((relative, std::fs::read(&path).unwrap()));
            }
        }
    }
    found
}

/// An app folder of the old id: a workspace with one page, the journal folder and the settings.
fn old_app_folder(old: &Path) -> String {
    let workspace = Workspace::open(&old.join("workspaces/default"), &old.join("journal")).unwrap();
    let page = add_page(&workspace, &Tree::new(), "Plan", "Alles bleibt erhalten");
    workspace.close().unwrap();
    let settings = Settings {
        workspaces: vec![KnownWorkspace {
            path: old.join("workspaces/default"),
            name: "Mein Arbeitsbereich".into(),
        }],
        calendars: vec![CalendarSource {
            id: "c1".into(),
            name: "Feiertage".into(),
            original: Some(PathBuf::from("/Users/test/Feiertage.ics")),
            read_at: 1,
        }],
        ..Settings::default()
    };
    settings.save(&old.join("settings.json")).unwrap();
    page
}

#[test]
fn ds_t46_the_old_folder_is_copied_once_and_stays_as_it_was() {
    let dir = tempfile::tempdir().unwrap();
    let old = dir.path().join("de.blattwerk.desktop");
    let new = dir.path().join("de.alturing.desktop");
    let page = old_app_folder(&old);
    let before = files(&old);

    let adopted = adopt_old_folder(&old, &new).unwrap().unwrap();
    assert_eq!(adopted.from, old);
    assert!(adopted.files >= 2);
    // A copy, not a move: the old folder is exactly as it was, the new one holds the same files.
    assert_eq!(files(&old), before);
    assert_eq!(files(&new), before);

    // The workspace opens from the new folder with its page.
    let workspace = Workspace::open(&new.join("workspaces/default"), &new.join("journal")).unwrap();
    let text = crdt_text::page_content(&workspace.load_state(&page).unwrap())
        .unwrap()
        .text;
    assert_eq!(text, "Alles bleibt erhalten");
    workspace.close().unwrap();

    // Stored paths follow into the new folder; paths elsewhere stay.
    let mut settings = Settings::load(&new.join("settings.json")).unwrap();
    assert!(settings.rebase(&old, &new));
    assert_eq!(settings.workspaces[0].path, new.join("workspaces/default"));
    assert_eq!(
        settings.calendars[0].original,
        Some(PathBuf::from("/Users/test/Feiertage.ics"))
    );
    assert!(!settings.rebase(&old, &new));

    // Only once: the new folder holds data now.
    assert_eq!(adopt_old_folder(&old, &new).unwrap(), None);
}

#[test]
fn an_interrupted_copy_is_finished_and_foreign_entries_are_left_alone() {
    let dir = tempfile::tempdir().unwrap();
    let old = dir.path().join("old");
    let new = dir.path().join("new");
    old_app_folder(&old);
    // The previous start stopped in the middle of a copy; a webview made its folder meanwhile.
    std::fs::create_dir_all(new.join(".notiz-tmp-adopt-workspaces/default")).unwrap();
    std::fs::write(new.join(".notiz-tmp-adopt-workspaces/default/half"), b"x").unwrap();
    std::fs::create_dir_all(new.join("EBWebView")).unwrap();
    std::fs::write(new.join("EBWebView/state"), b"webview").unwrap();

    adopt_old_folder(&old, &new).unwrap().unwrap();
    assert!(!new.join(".notiz-tmp-adopt-workspaces").exists());
    assert!(new.join("workspaces/default").is_dir());
    assert_eq!(
        std::fs::read(new.join("EBWebView/state")).unwrap(),
        b"webview"
    );
}

#[test]
fn nothing_happens_without_old_data_or_when_the_new_folder_has_data() {
    let dir = tempfile::tempdir().unwrap();
    let (old, new) = (dir.path().join("old"), dir.path().join("new"));
    // No old folder at all.
    assert_eq!(adopt_old_folder(&old, &new).unwrap(), None);
    assert!(!new.exists());
    // The new folder already has its own settings: it is never mixed with the old one.
    old_app_folder(&old);
    std::fs::create_dir_all(&new).unwrap();
    Settings::default()
        .save(&new.join("settings.json"))
        .unwrap();
    assert_eq!(adopt_old_folder(&old, &new).unwrap(), None);
    assert!(!new.join("workspaces").exists());
}

#[test]
fn a_copy_stopped_after_some_entries_is_finished_next_time() {
    let dir = tempfile::tempdir().unwrap();
    let (old, new) = (dir.path().join("old"), dir.path().join("new"));
    old_app_folder(&old);
    let before = files(&old);
    // The previous start had marked the copy as under way and finished the settings, then stopped:
    // the new folder already "holds data", yet the workspace is still missing.
    std::fs::create_dir_all(&new).unwrap();
    std::fs::write(new.join(".notiz-adopt-pending"), b"").unwrap();
    std::fs::copy(old.join("settings.json"), new.join("settings.json")).unwrap();

    adopt_old_folder(&old, &new).unwrap().unwrap();
    assert_eq!(files(&new), before);
    assert!(!new.join(".notiz-adopt-pending").exists());
    // Done: from now on the new folder is left alone.
    assert_eq!(adopt_old_folder(&old, &new).unwrap(), None);
}
