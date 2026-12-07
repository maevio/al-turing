//! DS-T08 (OFF-13): every example database of an earlier schema version in `fixtures/` opens with
//! today's app: migrated, contents unchanged, and a `pre-migration` backup taken first.
//!
//! The example databases are made by `make_fixture` with the migrations of their time. Before a
//! new migration is added, add the database of the version before it (UPDATE_FIXTURES=1), so every
//! earlier format stays covered.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};

use notiz_core::backup::BackupReason;
use notiz_core::crdt_text::{self, CONTENT_FRAGMENT};
use notiz_core::migrations::{self, latest_version};
use notiz_core::snapshot::{self, SnapshotKind};
use notiz_core::update_log::{self, DocKind};
use notiz_core::workspace::{DATABASE_FILE, Workspace};
use rusqlite::{Connection, params};
use yrs::types::xml::{XmlFragment, XmlTextPrelim};
use yrs::{Any, Doc, Map, MapPrelim, Transact, XmlElementPrelim};

const WORKSPACE_ID: &str = "fixture-workspace";
const TREE: &str = "fixture-tree";
const NOTES: &str = "fixture-notes";
const SHOPPING: &str = "fixture-shopping";
const OLD: &str = "fixture-old";

fn fixture(version: i64) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../fixtures")
        .join(format!("workspace-schema-v{version}.sqlite"))
}

fn page_update(lines: &[&str]) -> Vec<u8> {
    let doc = Doc::new();
    let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
    let mut txn = doc.transact_mut();
    for line in lines {
        let paragraph = fragment.push_back(&mut txn, XmlElementPrelim::empty("paragraph"));
        paragraph.push_back(&mut txn, XmlTextPrelim::new(*line));
    }
    txn.encode_update_v1()
}

fn tree_update() -> Vec<u8> {
    let doc = Doc::new();
    let meta = doc.get_or_insert_map("meta");
    let pages = doc.get_or_insert_map("pages");
    let mut txn = doc.transact_mut();
    meta.insert(&mut txn, "schemaVersion", Any::from(1));
    meta.insert(&mut txn, "name", Any::from("Beispiel"));
    meta.insert(&mut txn, "createdAt", Any::from(1_790_000_000_000.0));
    for (id, title, parent, trashed) in [
        (NOTES, "Notizen", None, None),
        (SHOPPING, "Einkauf", Some(NOTES), None),
        (OLD, "Alt", None, Some(1_790_000_100_000.0)),
    ] {
        let fields: Vec<(&str, Any)> = vec![
            ("title", Any::from(title)),
            ("parentId", parent.map_or(Any::Null, Any::from)),
            ("sortKey", Any::from("a0")),
            ("icon", Any::Null),
            ("kind", Any::from("flow")),
            ("createdAt", Any::from(1_790_000_000_000.0)),
            ("updatedAt", Any::from(1_790_000_000_000.0)),
            ("trashedAt", trashed.map_or(Any::Null, Any::from)),
        ];
        pages.insert(&mut txn, id, fields.into_iter().collect::<MapPrelim>());
    }
    txn.encode_update_v1()
}

/// A workspace database as the app of schema `version` wrote it: a page tree with a sub-page and
/// a page in the trash, page text written in two steps, and an automatic version.
fn make_fixture(version: i64, target: &Path) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let mut conn = Connection::open(&path).unwrap();
    migrations::run_until(&mut conn, version).unwrap();
    for (key, value) in [
        ("workspace_id", WORKSPACE_ID),
        ("device_id", "fixture-device"),
        ("created_at", "1790000000000"),
        // How the app finds the page tree, since schema 1.
        ("workspace_doc_id", TREE),
    ] {
        conn.execute(
            "INSERT INTO meta (key, value) VALUES (?1, ?2)",
            params![key, value],
        )
        .unwrap();
    }
    update_log::create_doc(&conn, TREE, DocKind::Workspace).unwrap();
    update_log::append(&mut conn, TREE, &[tree_update()], "fixture-device").unwrap();
    for (id, lines) in [
        (NOTES, &["Erste Notiz"][..]),
        (SHOPPING, &["Milch und Brot"][..]),
        (OLD, &["Längst erledigt"][..]),
    ] {
        update_log::create_doc(&conn, id, DocKind::Page).unwrap();
        update_log::append(&mut conn, id, &[page_update(lines)], "fixture-device").unwrap();
    }
    snapshot::create(&mut conn, NOTES, SnapshotKind::Auto, None).unwrap();
    update_log::append(
        &mut conn,
        NOTES,
        &[page_update(&["Zweite Zeile"])],
        "fixture-device",
    )
    .unwrap();
    // One file without a write-ahead log, as a copied database would be.
    std::fs::create_dir_all(target.parent().unwrap()).unwrap();
    let _ = std::fs::remove_file(target);
    conn.execute("VACUUM INTO ?1", [target.to_string_lossy()])
        .unwrap();
}

#[test]
fn ds_t08_every_earlier_schema_opens_migrated_with_a_backup_first() {
    for version in 1..=latest_version() {
        let path = fixture(version);
        if std::env::var("UPDATE_FIXTURES").is_ok() || !path.exists() {
            make_fixture(version, &path);
        }
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("ws");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::copy(&path, folder.join(DATABASE_FILE)).unwrap();

        let workspace = Workspace::open(&folder, &dir.path().join("journal")).unwrap();
        assert_eq!(workspace.workspace_id(), WORKSPACE_ID, "v{version}");
        let reader = notiz_core::db::open_reader(&folder.join(DATABASE_FILE)).unwrap();
        assert_eq!(
            migrations::schema_version(&reader).unwrap(),
            latest_version()
        );

        // OFF-13: a backup of the old format before anything changed – only when migrating.
        let before: Vec<_> = workspace
            .backups()
            .unwrap()
            .into_iter()
            .filter(|entry| entry.reason == BackupReason::PreMigration)
            .collect();
        if version < latest_version() {
            assert_eq!(before.len(), 1, "v{version}: pre-migration backup");
            assert_eq!(before[0].schema_version, version);
        } else {
            assert!(before.is_empty(), "v{version}: nothing to migrate");
        }

        // Contents unchanged: text, tree, trash, versions; and the search works on them.
        let text = |id: &str| {
            crdt_text::page_content(&workspace.load_state(id).unwrap())
                .unwrap()
                .text
        };
        assert!(text(NOTES).contains("Erste Notiz") && text(NOTES).contains("Zweite Zeile"));
        assert_eq!(text(SHOPPING), "Milch und Brot");
        assert_eq!(
            workspace.list_versions(NOTES).unwrap().len(),
            1,
            "v{version}"
        );
        workspace.flush_search_index();
        let hits = workspace.search("milch", 10).unwrap();
        assert_eq!(hits.len(), 1, "v{version}");
        assert_eq!(hits[0].path, vec!["Notizen".to_owned()]);
        assert!(
            workspace.search("erledigt", 10).unwrap().is_empty(),
            "trash stays out"
        );
        workspace.close().unwrap();
    }
}
