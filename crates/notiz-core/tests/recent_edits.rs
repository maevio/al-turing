//! The pages changed last (NAV-07, M14-3): newest first, pages in the trash left out, the time never
//! moves back, and it survives the compaction of the update log.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{Tree, add_page, open, page_text, save_tree};
use notiz_core::db::{self, now_ms};
use notiz_core::snapshot::{self, CompactionPolicy};
use notiz_core::workspace::{DATABASE_FILE, Workspace};

fn titles_in_order(
    workspace: &notiz_core::workspace::Workspace,
    ids: &[(&str, &str)],
) -> Vec<String> {
    workspace.flush_search_index();
    workspace
        .recently_edited(10)
        .unwrap()
        .into_iter()
        .map(|edit| {
            ids.iter()
                .find(|(id, _)| *id == edit.page_id)
                .map_or_else(|| edit.page_id.clone(), |(_, title)| (*title).to_owned())
        })
        .collect()
}

#[test]
fn lists_the_pages_changed_last_and_leaves_out_the_trash() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let garden = add_page(&workspace, &tree, "Garten", "Beete");
    std::thread::sleep(std::time::Duration::from_millis(5));
    let tools = add_page(&workspace, &tree, "Werkzeug", "Spaten");
    std::thread::sleep(std::time::Duration::from_millis(5));
    let old = add_page(&workspace, &tree, "Alt", "weg damit");
    let names = [
        (garden.as_str(), "Garten"),
        (tools.as_str(), "Werkzeug"),
        (old.as_str(), "Alt"),
    ];
    assert_eq!(
        titles_in_order(&workspace, &names),
        ["Alt", "Werkzeug", "Garten"]
    );

    // A new change moves a page to the front; a page in the trash leaves the list.
    std::thread::sleep(std::time::Duration::from_millis(5));
    workspace
        .save_updates(&garden, vec![page_text("Beete umgraben")])
        .unwrap();
    save_tree(&workspace, tree.trash(&old));
    assert_eq!(titles_in_order(&workspace, &names), ["Garten", "Werkzeug"]);
    assert!(workspace.recently_edited(1).unwrap().len() == 1);
}

#[test]
fn the_time_of_the_last_change_survives_compaction() {
    let (dir, workspace) = open();
    let tree = Tree::new();
    let page = add_page(&workspace, &tree, "Garten", "Beete");
    for round in 0..3 {
        workspace
            .save_updates(&page, vec![page_text(&format!("Runde {round}"))])
            .unwrap();
    }
    workspace.flush_search_index();
    let before = workspace.recently_edited(5).unwrap();
    assert_eq!(before.len(), 1);
    let ws = workspace.dir().to_path_buf();
    drop(workspace);

    // Compaction removes the updates (the workspace is closed: it is the only writer then).
    let mut conn = db::open(&ws.join(DATABASE_FILE)).unwrap();
    let policy = CompactionPolicy {
        max_updates: 1,
        max_bytes: 1,
        min_age_ms: 0,
    };
    snapshot::compact(&mut conn, &page, &policy, now_ms() + 60_000).unwrap();
    let left: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM doc_update WHERE doc_id = ?1",
            [&page],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(left, 0, "the updates are compacted away");
    drop(conn);

    let workspace = Workspace::open(&ws, &dir.path().join("journal")).unwrap();
    workspace.flush_search_index();
    assert_eq!(
        workspace.recently_edited(5).unwrap(),
        before,
        "compaction is no change of the content"
    );
}
