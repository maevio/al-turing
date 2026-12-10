//! Helpers shared by integration tests: the page tree and page documents as the frontend writes
//! them, and a workspace in a temporary folder.

// Each test file uses a different part of this module.
#![allow(dead_code, clippy::unwrap_used, clippy::expect_used)]

use notiz_core::crdt_text::CONTENT_FRAGMENT;
use notiz_core::db;
use notiz_core::update_log::DocKind;
use notiz_core::workspace::{DATABASE_FILE, Workspace};
use rusqlite::Connection;
use yrs::types::xml::{XmlFragment, XmlTextPrelim};
use yrs::{Any, Doc, Map, MapPrelim, Out, Transact, XmlElementPrelim};

/// The page tree as the frontend keeps it: every change builds on the previous state, like a
/// rename in the app (independent documents would count as concurrent edits).
pub struct Tree(Doc);

impl Tree {
    pub fn new() -> Self {
        Tree(Doc::new())
    }

    /// Adds a page or renames it; returns the update to store.
    pub fn set_title(&self, id: &str, title: &str) -> Vec<u8> {
        self.set(id, "title", Any::from(title))
    }

    pub fn set_parent(&self, id: &str, parent: &str) -> Vec<u8> {
        self.set(id, "parentId", Any::from(parent))
    }

    /// Position among siblings (byte-wise order), as the app stores it.
    pub fn set_sort_key(&self, id: &str, key: &str) -> Vec<u8> {
        self.set(id, "sortKey", Any::from(key))
    }

    /// Pins a page to the favorites at `key` (NAV-06), as the app stores it.
    #[allow(dead_code)]
    pub fn set_favorite(&self, id: &str, key: &str) -> Vec<u8> {
        self.set(id, "favoriteKey", Any::from(key))
    }

    /// Moves a page to the archive (NAV-27) at `at`, as the app stores it.
    pub fn archive(&self, id: &str, at: i64) -> Vec<u8> {
        self.set(id, "archivedAt", Any::from(at))
    }

    /// Makes the page a template (D-108), as the app stores it.
    pub fn make_template(&self, id: &str) -> Vec<u8> {
        self.set(id, "template", Any::Bool(true))
    }

    /// Gives a page a cover (ED-35), as the app stores it.
    pub fn set_cover(&self, id: &str, url: &str) -> Vec<u8> {
        self.set(id, "cover", Any::from(url))
    }

    /// Sets any field of a page entry (`kind`, `createdAt`, …), as the app stores it.
    pub fn set_field(&self, id: &str, key: &str, value: Any) -> Vec<u8> {
        self.set(id, key, value)
    }

    pub fn trash(&self, id: &str) -> Vec<u8> {
        self.set(id, "trashedAt", Any::from(9_000))
    }

    /// Takes the page out of the tree, as undoing its creation does; returns the update to store.
    pub fn remove(&self, id: &str) -> Vec<u8> {
        let pages = self.0.get_or_insert_map("pages");
        let mut txn = self.0.transact_mut();
        pages.remove(&mut txn, id);
        txn.encode_update_v1()
    }

    /// Gives a template a schedule (TPL-04, D-112) in the map `schedules`, as the app stores it.
    pub fn set_schedule(&self, template_id: &str, fields: Vec<(&str, Any)>) -> Vec<u8> {
        let schedules = self.0.get_or_insert_map("schedules");
        let mut txn = self.0.transact_mut();
        schedules.insert(
            &mut txn,
            template_id,
            fields.into_iter().collect::<MapPrelim>(),
        );
        txn.encode_update_v1()
    }

    fn set(&self, id: &str, key: &str, value: Any) -> Vec<u8> {
        let pages = self.0.get_or_insert_map("pages");
        let mut txn = self.0.transact_mut();
        match pages.get(&txn, id) {
            Some(Out::YMap(entry)) => {
                entry.insert(&mut txn, key, value);
            }
            _ => {
                let mut fields = vec![
                    ("title", Any::from("")),
                    ("sortKey", Any::from("a0")),
                    ("kind", Any::from("flow")),
                    ("createdAt", Any::from(1_000)),
                    ("updatedAt", Any::from(1_000)),
                ];
                fields.retain(|(name, _)| *name != key);
                fields.push((key, value));
                pages.insert(&mut txn, id, fields.into_iter().collect::<MapPrelim>());
            }
        }
        txn.encode_update_v1()
    }
}

/// A page document with one paragraph of text.
pub fn page_text(text: &str) -> Vec<u8> {
    let doc = Doc::new();
    let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
    let mut txn = doc.transact_mut();
    let paragraph = fragment.push_back(&mut txn, XmlElementPrelim::empty("paragraph"));
    paragraph.push_back(&mut txn, XmlTextPrelim::new(text));
    txn.encode_update_v1()
}

pub fn open() -> (tempfile::TempDir, Workspace) {
    let dir = tempfile::tempdir().unwrap();
    let workspace = Workspace::open(&dir.path().join("ws"), &dir.path().join("journal")).unwrap();
    (dir, workspace)
}

pub fn reader(workspace: &Workspace) -> Connection {
    db::open_reader(&workspace.dir().join(DATABASE_FILE)).unwrap()
}

/// Creates a page with title and text, as the app does (document first, then the tree entry).
pub fn add_page(workspace: &Workspace, tree: &Tree, title: &str, text: &str) -> String {
    let id = workspace.create_doc(DocKind::Page).unwrap();
    let tree_id = workspace.workspace_doc_id().to_owned();
    workspace
        .save_updates(&tree_id, vec![tree.set_title(&id, title)])
        .unwrap();
    workspace.save_updates(&id, vec![page_text(text)]).unwrap();
    id
}

/// Stores a change of the page tree.
pub fn save_tree(workspace: &Workspace, update: Vec<u8>) {
    let tree_id = workspace.workspace_doc_id().to_owned();
    workspace.save_updates(&tree_id, vec![update]).unwrap();
}

/// Overwrites the first page of a table with garbage, like a failing disk would. The database must
/// be closed.
pub fn damage_table(path: &std::path::Path, table: &str) {
    let (root_page, page_size): (i64, i64) = {
        let conn = Connection::open(path).unwrap();
        conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))
            .unwrap();
        let root: i64 = conn
            .query_row(
                "SELECT rootpage FROM sqlite_schema WHERE name = ?1",
                [table],
                |row| row.get(0),
            )
            .unwrap();
        let size: i64 = conn
            .query_row("PRAGMA page_size", [], |row| row.get(0))
            .unwrap();
        (root, size)
    };
    let mut bytes = std::fs::read(path).unwrap();
    let start = ((root_page - 1) * page_size) as usize;
    for byte in &mut bytes[start..start + page_size as usize] {
        *byte = 0x99;
    }
    std::fs::write(path, bytes).unwrap();
}

/// A new paragraph right after the paragraph containing `after`, as an update that builds on
/// `state`: without that paragraph it cannot be shown (CRDT updates wait for what they build on).
pub fn paragraph_after(state: &[u8], after: &str, text: &str) -> Vec<u8> {
    use yrs::types::xml::XmlOut;
    use yrs::updates::decoder::Decode;
    use yrs::{GetString, ReadTxn, Update};
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(state).unwrap())
        .unwrap();
    let before = doc.transact().state_vector();
    let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
    let index = {
        let txn = doc.transact();
        (0..fragment.len(&txn))
            .find(|&index| {
                matches!(fragment.get(&txn, index),
                    Some(XmlOut::Element(element)) if element.get_string(&txn).contains(after))
            })
            .expect("no paragraph with that text")
            + 1
    };
    {
        let mut txn = doc.transact_mut();
        let paragraph = fragment.insert(&mut txn, index, XmlElementPrelim::empty("paragraph"));
        paragraph.push_back(&mut txn, XmlTextPrelim::new(text));
    }
    doc.transact().encode_state_as_update_v1(&before)
}

/// Overwrites the file header and the list of tables (the first page) with garbage. The
/// database must be closed.
pub fn damage_header(path: &std::path::Path) {
    let page_size = checkpoint(path);
    overwrite_pages(path, page_size, &[1]);
}

/// Overwrites with garbage every database page that holds data of `doc_id` – in the update log
/// and in the stored versions – but no data of another document, like a failing disk under just
/// that page. Uses SQLite's page statistics (`dbstat`). The database must be closed.
pub fn damage_document(path: &std::path::Path, doc_id: &str) {
    let page_size = checkpoint(path);
    let conn = Connection::open(path).unwrap();
    let mut pages = Vec::new();
    for table in ["doc_update", "doc_snapshot"] {
        let owners: Vec<String> = conn
            .prepare(&format!("SELECT doc_id FROM {table} ORDER BY rowid"))
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        let stat = |kind: &str| -> Vec<(i64, i64, String)> {
            conn.prepare(
                "SELECT pageno, ncell, path FROM dbstat WHERE name = ?1 AND pagetype = ?2 ORDER BY path",
            )
            .unwrap()
            .query_map([table, kind], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
        };
        let overflow = stat("overflow");
        // Leaves in key order hold the rows in rowid order; an overflow page's path is its leaf's
        // path, the cell number and "+".
        let mut row = 0;
        for (leaf, cells, leaf_path) in stat("leaf") {
            let cells = &owners[row..row + cells as usize];
            if cells.iter().all(|owner| owner == doc_id) {
                pages.push(leaf);
            }
            for (cell, owner) in cells.iter().enumerate() {
                if owner == doc_id {
                    let prefix = format!("{leaf_path}{cell:03x}+");
                    pages.extend(
                        overflow
                            .iter()
                            .filter(|(_, _, path)| path.starts_with(&prefix))
                            .map(|(page, _, _)| *page),
                    );
                }
            }
            row += cells.len();
        }
    }
    drop(conn);
    assert!(!pages.is_empty(), "no page holds only data of {doc_id}");
    overwrite_pages(path, page_size, &pages);
}

/// Folds the write-ahead log into the file; returns the page size.
fn checkpoint(path: &std::path::Path) -> usize {
    let conn = Connection::open(path).unwrap();
    conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))
        .unwrap();
    let size: i64 = conn
        .query_row("PRAGMA page_size", [], |row| row.get(0))
        .unwrap();
    size as usize
}

fn overwrite_pages(path: &std::path::Path, page_size: usize, pages: &[i64]) {
    let mut bytes = std::fs::read(path).unwrap();
    for page in pages {
        let start = (*page as usize - 1) * page_size;
        for byte in &mut bytes[start..start + page_size] {
            *byte = 0x99;
        }
    }
    std::fs::write(path, bytes).unwrap();
}
