//! Version history (roadmap M5-1, OFF-03, BH-SAVE-08, D-21): automatic versions after a pause, during
//! long editing, when leaving a page and when closing; named versions; restore as a new change
//! with the previous state kept (DS-T17).

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::{Duration, Instant};

use notiz_core::crdt_text::{self, CONTENT_FRAGMENT};
use notiz_core::db;
use notiz_core::error::CoreError;
use notiz_core::snapshot::{self, SnapshotKind};
use notiz_core::versioner::VersionPolicy;
use notiz_core::workspace::{DATABASE_FILE, Workspace};
use yrs::types::xml::{XmlFragment, XmlTextPrelim};
use yrs::updates::decoder::Decode;
use yrs::{Doc, ReadTxn, Transact, Update, XmlElementPrelim};

mod common;

use common::{Tree, add_page, open, page_text};

fn text(state: &[u8]) -> String {
    crdt_text::page_content(state).unwrap().text
}

fn kinds(workspace: &Workspace, doc_id: &str) -> Vec<String> {
    workspace
        .list_versions(doc_id)
        .unwrap()
        .into_iter()
        .map(|version| version.kind)
        .collect()
}

/// Waits up to three seconds for the page to have `count` versions.
fn wait_for_versions(workspace: &Workspace, doc_id: &str, count: usize) {
    let started = Instant::now();
    while workspace.list_versions(doc_id).unwrap().len() < count {
        assert!(
            started.elapsed() < Duration::from_secs(3),
            "no version after 3 s"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn leaving_a_page_stores_a_version_only_if_it_changed() {
    let (_dir, workspace) = open();
    let page = add_page(&workspace, &Tree::new(), "Notizen", "Erster Stand");
    assert!(workspace.version_point(&page).unwrap());
    assert!(!workspace.version_point(&page).unwrap(), "nothing changed");

    workspace
        .save_updates(&page, vec![page_text("Zweiter Stand")])
        .unwrap();
    assert!(workspace.version_point(&page).unwrap());
    let versions = workspace.list_versions(&page).unwrap();
    assert_eq!(kinds(&workspace, &page), vec!["auto", "auto"]);
    // Newest first; each version holds the page as it was.
    let newest = text(&workspace.load_version(&page, versions[0].id).unwrap());
    let oldest = text(&workspace.load_version(&page, versions[1].id).unwrap());
    assert_eq!(oldest, "Erster Stand");
    assert!(newest.contains("Zweiter Stand") && newest.contains("Erster Stand"));

    // The page tree has no versions of its own.
    let tree = workspace.workspace_doc_id().to_owned();
    assert!(!workspace.version_point(&tree).unwrap());
    workspace.close().unwrap();
}

#[test]
fn a_pause_and_long_editing_store_versions_by_themselves() {
    let (_dir, workspace) = open();
    let page = add_page(&workspace, &Tree::new(), "Tagebuch", "Morgens");
    workspace.set_version_policy(VersionPolicy {
        pause: Duration::from_millis(300),
        max_active: Duration::from_secs(60),
    });
    // The change before the policy took effect still counts: one version after the pause.
    workspace
        .save_updates(&page, vec![page_text("Mittags")])
        .unwrap();
    wait_for_versions(&workspace, &page, 1);

    // Typing without a pause longer than 300 ms: the version comes after at most `max_active`.
    workspace.set_version_policy(VersionPolicy {
        pause: Duration::from_secs(60),
        max_active: Duration::from_millis(400),
    });
    let started = Instant::now();
    while workspace.list_versions(&page).unwrap().len() < 2 {
        assert!(
            started.elapsed() < Duration::from_secs(3),
            "no version during long editing"
        );
        workspace
            .save_updates(&page, vec![page_text("Abends")])
            .unwrap();
        std::thread::sleep(Duration::from_millis(50));
    }
    assert_eq!(workspace.version_error(), None);
    workspace.close().unwrap();
}

#[test]
fn closing_the_app_stores_the_pending_versions() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    let workspace = Workspace::open(&folder, &journals).unwrap();
    let page = add_page(&workspace, &Tree::new(), "Liste", "Brot");
    workspace.close().unwrap();

    let workspace = Workspace::open(&folder, &journals).unwrap();
    assert_eq!(kinds(&workspace, &page), vec!["auto"]);
    workspace.close().unwrap();
}

#[test]
fn named_versions_keep_their_name_and_compaction_snapshots_stay_hidden() {
    let (_dir, workspace) = open();
    let page = add_page(&workspace, &Tree::new(), "Bericht", "Gliederung");
    let named = workspace
        .create_version(&page, SnapshotKind::Named, Some("  Erster Entwurf  "))
        .unwrap();
    assert_eq!(named.kind, "named");
    assert_eq!(named.label.as_deref(), Some("Erster Entwurf"));
    let long = workspace
        .create_version(&page, SnapshotKind::Named, Some(&"x".repeat(300)))
        .unwrap();
    assert_eq!(long.label.map(|label| label.chars().count()), Some(100));

    // An unchanged page needs no automatic version after a named one.
    assert!(!workspace.version_point(&page).unwrap());

    {
        let mut conn = db::open(&workspace.dir().join(DATABASE_FILE)).unwrap();
        snapshot::create(&mut conn, &page, SnapshotKind::Compaction, None).unwrap();
    }
    assert_eq!(kinds(&workspace, &page), vec!["named", "named"]);

    let other = add_page(&workspace, &Tree::new(), "Andere", "Text");
    assert!(matches!(
        workspace.load_version(&other, named.id),
        Err(CoreError::UnknownVersion(_))
    ));
    assert!(matches!(
        workspace.create_version("gibt-es-nicht", SnapshotKind::Named, Some("x")),
        Err(CoreError::UnknownDocument(_))
    ));
    workspace.close().unwrap();
}

/// DS-T17: restoring writes the old content as a new change; the state before stays as a version.
#[test]
fn ds_t17_restore_keeps_the_previous_state_as_a_version() {
    let (_dir, workspace) = open();
    let page = add_page(&workspace, &Tree::new(), "Plan", "Erster Stand");
    workspace
        .create_version(&page, SnapshotKind::Named, Some("Anfang"))
        .unwrap();
    workspace
        .save_updates(&page, vec![page_text("Zweiter Stand")])
        .unwrap();

    // What the app does: version "before restore", then the old content as a new change.
    let before = workspace
        .create_version(&page, SnapshotKind::PreRestore, None)
        .unwrap();
    let current = Doc::new();
    current
        .transact_mut()
        .apply_update(Update::decode_v1(&workspace.load_state(&page).unwrap()).unwrap())
        .unwrap();
    let vector = current.transact().state_vector();
    {
        // Replace the whole content with the old one, as the app does.
        let fragment = current.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
        let mut txn = current.transact_mut();
        let length = fragment.len(&txn);
        fragment.remove_range(&mut txn, 0, length);
        let paragraph = fragment.push_back(&mut txn, XmlElementPrelim::empty("paragraph"));
        paragraph.push_back(&mut txn, XmlTextPrelim::new("Erster Stand"));
    }
    let change = current.transact().encode_state_as_update_v1(&vector);
    workspace.save_updates(&page, vec![change]).unwrap();

    assert_eq!(text(&workspace.load_state(&page).unwrap()), "Erster Stand");
    let previous = text(&workspace.load_version(&page, before.id).unwrap());
    assert!(
        previous.contains("Zweiter Stand"),
        "state before restore kept"
    );
    assert_eq!(kinds(&workspace, &page), vec!["pre-restore", "named"]);
    // The restore is an ordinary change: the next version point stores it.
    assert!(workspace.version_point(&page).unwrap());
    workspace.close().unwrap();
}
