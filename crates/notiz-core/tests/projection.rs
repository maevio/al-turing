//! Page projection (roadmap M2-3) against the fixture written by the frontend's own tree code.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::projection::{self, PageRow};
use notiz_core::update_log::{self, DocKind};
use notiz_core::workspace::Workspace;
use notiz_core::{db, journal::SaveOutcome};
use rusqlite::Connection;

const FIXTURE: &[u8] = include_bytes!("fixtures/workspace-v1.bin");

/// (id, parent id, title, icon, trashed at)
type Row = (String, Option<String>, String, Option<String>, Option<i64>);

fn rows(conn: &Connection) -> Vec<Row> {
    conn.prepare("SELECT id, parent_id, title, icon, trashed_at FROM page ORDER BY id")
        .unwrap()
        .query_map([], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
            ))
        })
        .unwrap()
        .map(Result::unwrap)
        .collect()
}

#[test]
fn reads_the_page_records_written_by_the_frontend() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = db::open(&dir.path().join("w.sqlite")).unwrap();
    update_log::create_doc(&conn, "ws", DocKind::Workspace).unwrap();
    update_log::append(&mut conn, "ws", &[FIXTURE.to_vec()], "frontend").unwrap();

    let pages = projection::pages_of_workspace(&conn, "ws").unwrap();
    let garden: &PageRow = pages.iter().find(|page| page.id == "p-garten").unwrap();
    assert_eq!(garden.title, "Gartenplanung");
    assert_eq!(garden.parent_id.as_deref(), Some("p-projekte"));
    assert_eq!(garden.kind, "flow");
    assert_eq!((garden.created_at, garden.updated_at), (3_000, 6_000));
    assert!(!garden.sort_key.is_empty());

    assert_eq!(projection::rebuild_pages(&mut conn, "ws").unwrap(), 4);
    assert_eq!(
        rows(&conn),
        vec![
            ("p-alt".into(), None, "Alt".into(), None, Some(8_000)),
            (
                "p-garten".into(),
                Some("p-projekte".into()),
                "Gartenplanung".into(),
                None,
                None
            ),
            (
                "p-kuehl".into(),
                None,
                "Kühlschrank-Liste".into(),
                None,
                None
            ),
            (
                "p-projekte".into(),
                None,
                "Projekte".into(),
                Some("folder".into()),
                None
            ),
        ]
    );
}

// DS-T10 (page list part): the projection can be thrown away and rebuilt identically.
#[test]
fn rebuild_after_losing_the_table_gives_the_same_rows() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = db::open(&dir.path().join("w.sqlite")).unwrap();
    update_log::create_doc(&conn, "ws", DocKind::Workspace).unwrap();
    update_log::append(&mut conn, "ws", &[FIXTURE.to_vec()], "frontend").unwrap();
    projection::rebuild_pages(&mut conn, "ws").unwrap();
    let before = rows(&conn);
    conn.execute("DELETE FROM page", []).unwrap();
    conn.execute(
        "INSERT INTO page (id, sort_key, kind, created_at, updated_at) VALUES ('ghost', 'a0', 'flow', 0, 0)",
        [],
    )
    .unwrap();
    projection::rebuild_pages(&mut conn, "ws").unwrap();
    assert_eq!(rows(&conn), before);
}

#[test]
fn workspace_creates_its_tree_document_once() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journals) = (dir.path().join("ws"), dir.path().join("journal"));
    let first_id = {
        let workspace = Workspace::open(&folder, &journals).unwrap();
        let id = workspace.workspace_doc_id().to_owned();
        let outcome = workspace.save_updates(&id, vec![FIXTURE.to_vec()]).unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }));
        assert_eq!(workspace.rebuild_page_projection().unwrap(), 4);
        workspace.close().unwrap();
        id
    };
    let workspace = Workspace::open(&folder, &journals).unwrap();
    assert_eq!(workspace.workspace_doc_id(), first_id);
}
