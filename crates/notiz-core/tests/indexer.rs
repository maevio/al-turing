//! Search index (roadmap M4-1): text extraction from a page written by the real editor, the
//! background indexer, umlaut spellings, catching up after a restart and the full rebuild (DS-T10).

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::{Duration, Instant};

use notiz_core::crdt_text::{self, CONTENT_FRAGMENT};
use notiz_core::db;
use notiz_core::search_text::normalize;
use notiz_core::update_log::DocKind;
use notiz_core::workspace::{DATABASE_FILE, Workspace};
use rusqlite::Connection;
use yrs::types::xml::{XmlFragment, XmlTextPrelim};
use yrs::{Doc, ReadTxn, StateVector, Transact};

mod common;

use common::{Tree, add_page, open, page_text, reader, save_tree};

const PAGE_FIXTURE: &[u8] = include_bytes!("fixtures/page-v1.bin");

#[test]
fn extracts_text_and_page_links_written_by_the_editor() {
    let content = crdt_text::page_content(PAGE_FIXTURE).unwrap();
    assert_eq!(
        content.text.lines().collect::<Vec<_>>(),
        vec![
            "Kühlschrank reparieren",
            "Der Techniker kommt Dienstag, siehe  und Anleitung.",
            "Ersatzteil bestellen",
            "Größe messen",
            "Nicht vergessen: Strom abschalten",
            "let maß = 1;",
            "Teil",
            "Preis",
            "Dichtung",
            "12 €",
            "Mehr unter",
        ]
    );
    assert_eq!(
        content.links.iter().cloned().collect::<Vec<_>>(),
        vec!["p-garten", "p-projekte"]
    );
    // Each link knows its block (the editor's ids) and that block's text with the link marked
    // (backlinks, NAV-16).
    assert_eq!(content.places.len(), 2);
    for place in &content.places {
        assert!(!place.block.is_empty(), "block id of {place:?}");
        let mark = format!("{0}{1}{0}", crdt_text::LINK_MARK, place.target);
        assert!(place.context.contains(&mark), "{place:?}");
    }
}

/// Page ids matching a query, run as the search will: both sides normalised.
fn search(conn: &Connection, query: &str) -> Vec<String> {
    conn.prepare("SELECT page_id FROM page_fts WHERE page_fts MATCH ?1 ORDER BY page_id")
        .unwrap()
        .query_map([normalize(query)], |row| row.get(0))
        .unwrap()
        .map(Result::unwrap)
        .collect()
}

#[test]
fn a_change_is_found_within_two_seconds_and_umlaut_spellings_meet() {
    let (_dir, workspace) = open();
    let id = add_page(
        &workspace,
        &Tree::new(),
        "Einkauf",
        "Neuer Kühlschrank für die Küche",
    );
    let conn = reader(&workspace);

    let started = Instant::now();
    while search(&conn, "Kuehlschrank").is_empty() {
        assert!(
            started.elapsed() < Duration::from_secs(2),
            "not indexed within 2 s"
        );
        std::thread::sleep(Duration::from_millis(50));
    }
    for query in ["Kühlschrank", "kuehlschrank", "KUECHE", "Küche", "einkauf"] {
        assert_eq!(search(&conn, query), vec![id.clone()], "query {query}");
    }
    let (title, body): (String, String) = conn
        .query_row(
            "SELECT title, body FROM page_text WHERE page_id = ?1",
            [&id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(
        (title.as_str(), body.as_str()),
        ("Einkauf", "Neuer Kühlschrank für die Küche"),
        "excerpts come from the original text"
    );
    workspace.close().unwrap();
}

#[test]
fn renames_and_links_reach_the_index() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let target = add_page(&workspace, &tree, "Garten", "Beete planen");
    let source = workspace.create_doc(DocKind::Page).unwrap();
    let tree_id = workspace.workspace_doc_id().to_owned();
    workspace
        .save_updates(&tree_id, vec![tree.set_title(&source, "Quelle")])
        .unwrap();
    // A page link to the garden page, as the editor stores it.
    let doc = Doc::new();
    let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
    {
        let mut txn = doc.transact_mut();
        let paragraph = fragment.push_back(&mut txn, yrs::XmlElementPrelim::empty("paragraph"));
        paragraph.push_back(&mut txn, XmlTextPrelim::new("Siehe "));
        let link = paragraph.push_back(&mut txn, yrs::XmlElementPrelim::empty("pageRef"));
        yrs::types::xml::Xml::insert_attribute(&link, &mut txn, "pageId", target.as_str());
    }
    let state = doc
        .transact()
        .encode_state_as_update_v1(&StateVector::default());
    workspace.save_updates(&source, vec![state]).unwrap();
    workspace
        .save_updates(&tree_id, vec![tree.set_title(&target, "Gartenplanung")])
        .unwrap();
    workspace.flush_search_index();

    let conn = reader(&workspace);
    assert_eq!(search(&conn, "gartenplanung"), vec![target.clone()]);
    assert!(search(&conn, "garten").is_empty(), "old title is gone");
    let links: Vec<(String, String)> = conn
        .prepare("SELECT src_page, dst_page FROM page_link")
        .unwrap()
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    assert_eq!(links, vec![(source, target)]);
    assert_eq!(workspace.search_index_error(), None);
    workspace.close().unwrap();
}

#[test]
fn catches_up_after_a_restart_and_rebuilds_to_the_same_result() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    let workspace = Workspace::open(&folder, &journals).unwrap();
    let id = add_page(&workspace, &Tree::new(), "Notizen", "Erster Stand");
    workspace.flush_search_index();
    workspace.close().unwrap();

    // Changed behind the indexer's back: stored, but the index state is reset (as after a crash
    // between saving and indexing).
    {
        let conn = db::open(&folder.join(DATABASE_FILE)).unwrap();
        conn.execute("DELETE FROM index_state", []).unwrap();
        conn.execute("DELETE FROM page_fts", []).unwrap();
    }
    let workspace = Workspace::open(&folder, &journals).unwrap();
    workspace.flush_search_index();
    let conn = reader(&workspace);
    let started = Instant::now();
    while search(&conn, "erster").is_empty() {
        assert!(
            started.elapsed() < Duration::from_secs(3),
            "start did not catch up"
        );
        std::thread::sleep(Duration::from_millis(50));
    }

    // DS-T10: dropping and rebuilding the projections gives the same index.
    let snapshot = |conn: &Connection| -> Vec<(String, String, String)> {
        conn.prepare("SELECT page_id, title, body FROM page_text ORDER BY page_id")
            .unwrap()
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
            .unwrap()
            .map(Result::unwrap)
            .collect()
    };
    let before = snapshot(&conn);
    workspace.rebuild_search_index();
    assert_eq!(snapshot(&conn), before);
    assert_eq!(search(&conn, "stand"), vec![id]);
    workspace.close().unwrap();
}

#[test]
fn documents_that_are_not_pages_in_the_tree_stay_out() {
    let (_dir, workspace) = open();
    let orphan = workspace.create_doc(DocKind::Page).unwrap();
    workspace
        .save_updates(&orphan, vec![page_text("Verwaister Inhalt")])
        .unwrap();
    // A new page whose tree entry and content arrive in the same round is indexed right away.
    let page = add_page(&workspace, &Tree::new(), "Neu", "Frischer Inhalt");
    workspace.flush_search_index();
    let conn = reader(&workspace);
    assert!(search(&conn, "verwaister").is_empty());
    assert_eq!(search(&conn, "frischer"), vec![page]);
    workspace.close().unwrap();
}

#[test]
fn a_page_back_in_the_tree_is_found_by_its_text_again() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let id = add_page(&workspace, &tree, "Vorrat", "Wurzelgemüse kühl lagern");
    workspace.flush_search_index();
    let conn = reader(&workspace);
    assert_eq!(search(&conn, "wurzelgemuse"), vec![id.clone()]);

    // Undo takes the new page out of the tree, redo brings it back; its text did not change.
    save_tree(&workspace, tree.remove(&id));
    workspace.flush_search_index();
    assert!(search(&conn, "wurzelgemuse").is_empty());
    save_tree(&workspace, tree.set_title(&id, "Vorrat"));
    workspace.flush_search_index();
    assert_eq!(search(&conn, "wurzelgemuse"), vec![id]);
    assert_eq!(workspace.search_index_error(), None);
    workspace.close().unwrap();
}

#[test]
fn an_unreadable_document_is_reported_and_the_rest_is_indexed() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let broken = add_page(&workspace, &tree, "Kaputt", "Erster Stand");
    workspace.flush_search_index();
    // A stored change that cannot be read (only possible through damage outside the app).
    {
        let conn = db::open(&workspace.dir().join(DATABASE_FILE)).unwrap();
        conn.execute(
            "INSERT INTO doc_update (doc_id, data, created_at, device_id) VALUES (?1, x'00ff', 0, 'x')",
            [&broken],
        )
        .unwrap();
    }
    workspace.rebuild_search_index();
    let healthy = add_page(&workspace, &tree, "Gesund", "Zweiter Stand");
    workspace.flush_search_index();

    let conn = reader(&workspace);
    assert_eq!(search(&conn, "zweiter"), vec![healthy]);
    assert!(
        workspace.search_index_error().is_some(),
        "the problem is visible"
    );
    workspace.close().unwrap();
}
