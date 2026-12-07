//! Search index (M4-1, ARCHITECTURE §4.1 step 5): a background thread keeps the search tables –
//! `page_text`, `page_fts`, `page_link`, `block_marker` and `index_state` – in step with the documents, about a
//! second after the last change. All of them are projections and can be rebuilt (DS-T10).
//!
//! The thread reads documents over its own read connection and writes only through the writer
//! thread. On start it catches up with everything changed while it was not running (e.g. a crash).

use std::collections::BTreeSet;
use std::path::Path;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};

use crate::canvas;
use crate::collection;
use crate::crdt_text;
use crate::db;
use crate::error::CoreError;
use crate::projection;
use crate::search_text::normalize;
use crate::update_log;
use crate::writer::Writer;

/// Quiet time after the last change before indexing, and the longest wait during non-stop typing.
const QUIET: Duration = Duration::from_millis(1000);
const MAX_WAIT: Duration = Duration::from_millis(2000);
/// After a failed round: when to try again (without waiting for the next change).
const RETRY: Duration = Duration::from_secs(30);
/// Nothing to do: the thread only wakes up for messages.
const IDLE: Duration = Duration::from_secs(3600);

enum Message {
    Changed(String),
    /// Index everything pending now and confirm.
    Flush(mpsc::SyncSender<()>),
    /// Drop all search data, index every document again and confirm.
    Rebuild(mpsc::SyncSender<()>),
}

pub struct Indexer {
    sender: Option<Sender<Message>>,
    thread: Option<JoinHandle<()>>,
    last_error: Arc<Mutex<Option<String>>>,
}

impl Indexer {
    pub fn start(
        database: &Path,
        writer: Writer,
        workspace_doc_id: String,
    ) -> Result<Indexer, CoreError> {
        let reader = db::open_reader(database)?;
        let (sender, receiver) = mpsc::channel();
        let last_error = Arc::new(Mutex::new(None));
        let worker = Worker {
            reader,
            writer,
            workspace_doc_id,
            last_error: Arc::clone(&last_error),
        };
        let thread = std::thread::Builder::new()
            .name("indexer".into())
            .spawn(move || worker.run(&receiver))?;
        Ok(Indexer {
            sender: Some(sender),
            thread: Some(thread),
            last_error,
        })
    }

    /// A document was stored; it will be indexed shortly.
    pub fn changed(&self, doc_id: &str) {
        self.send(Message::Changed(doc_id.to_owned()));
    }

    /// Indexes everything pending now (tests, before backups or export).
    pub fn flush(&self) {
        let (done, wait) = mpsc::sync_channel(1);
        self.send(Message::Flush(done));
        let _ = wait.recv();
    }

    /// Rebuilds the whole index from the documents (DS-T10).
    pub fn rebuild(&self) {
        let (done, wait) = mpsc::sync_channel(1);
        self.send(Message::Rebuild(done));
        let _ = wait.recv();
    }

    /// The last indexing error, if the index is behind because of it.
    pub fn last_error(&self) -> Option<String> {
        self.last_error.lock().ok().and_then(|error| error.clone())
    }

    /// Finishes the current batch and stops; called before the writer thread stops.
    pub fn stop(mut self) {
        self.sender.take();
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }

    fn send(&self, message: Message) {
        if let Some(sender) = &self.sender {
            // A stopped indexer only means the index catches up on the next start.
            let _ = sender.send(message);
        }
    }
}

struct Worker {
    reader: Connection,
    writer: Writer,
    workspace_doc_id: String,
    last_error: Arc<Mutex<Option<String>>>,
}

impl Worker {
    fn run(self, receiver: &Receiver<Message>) {
        let mut pending: BTreeSet<String> = BTreeSet::new();
        // Documents changed while the indexer was not running (e.g. a crash) are found first.
        let mut catch_up = true;
        let mut first_change: Option<Instant> = Some(Instant::now());
        let mut retry_at: Option<Instant> = None;
        loop {
            let wait = match (first_change, retry_at) {
                (Some(started), _) => QUIET.min(MAX_WAIT.saturating_sub(started.elapsed())),
                (None, Some(at)) => at.saturating_duration_since(Instant::now()),
                (None, None) => IDLE,
            };
            match receiver.recv_timeout(wait) {
                Ok(Message::Changed(doc_id)) => {
                    pending.insert(doc_id);
                    first_change.get_or_insert_with(Instant::now);
                    continue;
                }
                Ok(Message::Flush(done)) => {
                    self.round(&mut pending, &mut catch_up);
                    let _ = done.send(());
                }
                Ok(Message::Rebuild(done)) => {
                    match self.clear() {
                        Ok(()) => catch_up = true,
                        Err(error) => self.report(&error),
                    }
                    self.round(&mut pending, &mut catch_up);
                    let _ = done.send(());
                }
                Err(RecvTimeoutError::Timeout) => self.round(&mut pending, &mut catch_up),
                Err(RecvTimeoutError::Disconnected) => {
                    self.round(&mut pending, &mut catch_up);
                    return;
                }
            }
            first_change = None;
            retry_at = (catch_up || !pending.is_empty()).then(|| Instant::now() + RETRY);
        }
    }

    /// One round: find what was missed if needed, then index the pending documents. Whatever
    /// fails stays pending (or `catch_up` stays set) for the next round.
    fn round(&self, pending: &mut BTreeSet<String>, catch_up: &mut bool) {
        if *catch_up {
            match self.stale_documents() {
                Ok(stale) => {
                    pending.extend(stale);
                    *catch_up = false;
                }
                Err(error) => self.report(&error),
            }
        }
        let indexed = self.index(pending);
        if indexed
            && !*catch_up
            && let Ok(mut last) = self.last_error.lock()
        {
            *last = None;
        }
    }

    fn report(&self, error: &CoreError) {
        if let Ok(mut last) = self.last_error.lock() {
            *last = Some(error.to_string());
        }
    }

    /// Indexes the pending documents; failed ones stay pending. True if nothing failed.
    fn index(&self, pending: &mut BTreeSet<String>) -> bool {
        let mut failed = BTreeSet::new();
        let mut batch = std::mem::take(pending);
        // The tree first: a page created in this round must already be known as a page, and a
        // page that is back in the tree (e.g. undo, redo) needs its text indexed again.
        if batch.remove(&self.workspace_doc_id) {
            match self.index_tree() {
                Ok(appeared) => batch.extend(appeared),
                Err(error) => {
                    self.report(&error);
                    failed.insert(self.workspace_doc_id.clone());
                }
            }
        }
        // Text is extracted here, outside the writer; the writer stores up to `WRITE_BATCH` pages
        // per transaction (one flush to disk each instead of one per page).
        let mut prepared = Vec::new();
        for doc_id in batch {
            match self.prepare_page(&doc_id) {
                Ok(Some(page)) => prepared.push(page),
                Ok(None) => {}
                Err(error) => {
                    self.report(&error);
                    failed.insert(doc_id);
                }
            }
            if prepared.len() >= WRITE_BATCH {
                self.write_pages(std::mem::take(&mut prepared), &mut failed);
            }
        }
        self.write_pages(prepared, &mut failed);
        let indexed = failed.is_empty();
        *pending = failed;
        indexed
    }

    /// Documents whose newest stored change is not yet in the index.
    fn stale_documents(&self) -> Result<BTreeSet<String>, CoreError> {
        let mut statement = self.reader.prepare(
            "SELECT d.id FROM doc d LEFT JOIN index_state s ON s.doc_id = d.id
             WHERE d.kind IN ('page', 'workspace', 'database', 'canvas')
               AND COALESCE(s.indexed_upto_seq, -1) < MAX(
                 COALESCE((SELECT MAX(seq) FROM doc_update u WHERE u.doc_id = d.id), 0),
                 COALESCE((SELECT MAX(upto_seq) FROM doc_snapshot n WHERE n.doc_id = d.id), 0))",
        )?;
        let ids = statement
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<Result<BTreeSet<_>, _>>()?;
        Ok(ids)
    }

    fn clear(&self) -> Result<(), CoreError> {
        self.writer.run(|conn| {
            let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
            tx.execute_batch(
                "DELETE FROM page_fts; INSERT INTO page_trigram (page_trigram) VALUES ('delete-all');
                 DELETE FROM page_text; DELETE FROM page_link; DELETE FROM block_marker;
                 DELETE FROM index_state;",
            )?;
            tx.commit()?;
            Ok(())
        })
    }

    /// Brings titles up to date with the page tree; returns the pages that are new in the index.
    fn index_tree(&self) -> Result<Vec<String>, CoreError> {
        // Read the newest position first: a change stored meanwhile is indexed in the next round.
        let upto = latest_seq(&self.reader, &self.workspace_doc_id)?;
        let workspace = self.workspace_doc_id.clone();
        self.writer.run(move |conn| {
            // Titles and the tree come from the workspace document (page projection).
            projection::rebuild_pages(conn, &workspace)?;
            let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
            let appeared = sync_titles(&tx)?;
            mark_indexed(&tx, &workspace, upto)?;
            tx.commit()?;
            Ok(appeared)
        })
    }

    /// Reads a page's text, links and record fields, or a collection's schema (D-69); `None` for
    /// other documents.
    fn prepare_page(&self, doc_id: &str) -> Result<Option<PreparedPage>, CoreError> {
        // Read the newest position first: a change stored meanwhile is indexed in the next round.
        let upto = latest_seq(&self.reader, doc_id)?;
        let kind: Option<String> = self
            .reader
            .query_row("SELECT kind FROM doc WHERE id = ?1", [doc_id], |row| {
                row.get(0)
            })
            .optional()?;
        let doc = match kind.as_deref() {
            Some("page" | "database" | "canvas") => update_log::load_doc(&self.reader, doc_id)?,
            _ => return Ok(None),
        };
        let prepared = if kind.as_deref() == Some("database") {
            Prepared::Collection {
                properties: collection::properties_of(&doc),
                positions: collection::positions_of(&doc),
            }
        } else if kind.as_deref() == Some("canvas") {
            Prepared::Page {
                content: canvas::content_of(&doc),
                record: None,
            }
        } else {
            Prepared::Page {
                content: crdt_text::content_of(&doc),
                record: collection::record_of(&doc).map(Box::new),
            }
        };
        Ok(Some(PreparedPage {
            id: doc_id.to_owned(),
            upto,
            prepared,
        }))
    }

    /// Stores prepared pages in one transaction; if it fails, all of them stay pending.
    fn write_pages(&self, pages: Vec<PreparedPage>, failed: &mut BTreeSet<String>) {
        if pages.is_empty() {
            return;
        }
        let ids: Vec<String> = pages.iter().map(|page| page.id.clone()).collect();
        let result = self.writer.run(move |conn| {
            let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
            for page in &pages {
                store_page(&tx, page)?;
            }
            tx.commit()?;
            Ok(())
        });
        if let Err(error) = result {
            self.report(&error);
            failed.extend(ids);
        }
    }
}

/// Pages per write transaction while indexing.
const WRITE_BATCH: usize = 100;

/// A document read and ready to store in the projections.
struct PreparedPage {
    id: String,
    upto: i64,
    prepared: Prepared,
}

enum Prepared {
    /// Text and links for the search; record fields if the page is a record of a collection.
    Page {
        content: crdt_text::PageContent,
        // Boxed: a record's fields are much larger than what a collection carries.
        record: Option<Box<collection::RecordFields>>,
    },
    /// The schema of a collection and where records were moved by hand.
    Collection {
        properties: Vec<collection::PropertyRow>,
        positions: Vec<collection::ViewPosition>,
    },
}

fn store_page(tx: &Transaction, page: &PreparedPage) -> Result<(), CoreError> {
    // A change stored after the page was read (e.g. a value written straight into the projection)
    // would be overwritten with the older state: leave the page for the next round, which reads it
    // again – its index position stays behind, so it is not forgotten.
    if latest_seq(tx, &page.id)? > page.upto {
        return Ok(());
    }
    note_edit(tx, &page.id, page.upto)?;
    let (content, record) = match &page.prepared {
        Prepared::Collection {
            properties,
            positions,
        } => {
            collection::store_properties(tx, &page.id, properties)?;
            collection::store_positions(tx, &page.id, positions)?;
            return mark_indexed(tx, &page.id, page.upto);
        }
        Prepared::Page { content, record } => {
            collection::store_record(tx, &page.id, record.as_deref())?;
            if record.is_some() {
                collection::store_preview(tx, &page.id, content.first_image.as_deref())?;
            }
            // A record template is not found, links nowhere and has no open tasks (D-109): its
            // copies do, once they are made.
            if record.as_ref().is_some_and(|record| record.template) {
                remove_page(tx, &page.id)?;
                return mark_indexed(tx, &page.id, page.upto);
            }
            (content, record)
        }
    };
    // A record is a page of its own without a place in the tree: its title and text values are
    // found together with its blocks (D-75).
    let (title, body) = match record {
        Some(record) => (record.title.clone(), record_text(&content.text, record)),
        None => {
            let title: Option<String> = tx
                .query_row("SELECT title FROM page WHERE id = ?1", [&page.id], |row| {
                    row.get(0)
                })
                .optional()?;
            // Documents that are not (or no longer) a page in the tree stay out of the index.
            let Some(title) = title else {
                remove_page(tx, &page.id)?;
                return mark_indexed(tx, &page.id, page.upto);
            };
            (title, content.text.clone())
        }
    };
    write_page(tx, &page.id, &title, &body)?;
    tx.execute("DELETE FROM page_link WHERE src_page = ?1", [&page.id])?;
    for place in &content.places {
        tx.execute(
            "INSERT OR IGNORE INTO page_link (src_page, src_block, dst_page, context)
             VALUES (?1, ?2, ?3, ?4)",
            params![page.id, place.block, place.target, place.context],
        )?;
    }
    tx.execute("DELETE FROM block_marker WHERE page_id = ?1", [&page.id])?;
    for marker in &content.markers {
        tx.execute(
            "INSERT OR IGNORE INTO block_marker
               (page_id, block_id, marker_id, done_at, context, block_order)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                page.id,
                marker.block,
                marker.marker,
                marker.done_at,
                marker.context,
                marker.order
            ],
        )?;
    }
    mark_indexed(tx, &page.id, page.upto)
}

/// What the search finds in a record: its blocks, its texts, addresses and phone numbers.
fn record_text(blocks: &str, record: &collection::RecordFields) -> String {
    let mut text = blocks.to_owned();
    for value in record.values.values() {
        if let collection::Value::Text { v }
        | collection::Value::RichText { v, .. }
        | collection::Value::Url { v }
        | collection::Value::Email { v }
        | collection::Value::Phone { v } = value
        {
            text.push('\n');
            text.push_str(v);
        }
    }
    text
}

/// Newest stored position of a document: its last update or the snapshot that replaced updates.
fn latest_seq(conn: &Connection, doc_id: &str) -> Result<i64, CoreError> {
    Ok(conn.query_row(
        "SELECT MAX(
           COALESCE((SELECT MAX(seq) FROM doc_update WHERE doc_id = ?1), 0),
           COALESCE((SELECT MAX(upto_seq) FROM doc_snapshot WHERE doc_id = ?1), 0))",
        [doc_id],
        |row| row.get(0),
    )?)
}

/// Notes when the content last changed (M14-3): the newest update indexed now. Never moves back.
fn note_edit(tx: &Transaction, doc_id: &str, upto: i64) -> Result<(), CoreError> {
    tx.execute(
        "INSERT INTO page_activity (doc_id, edited_at)
         SELECT ?1, latest FROM (
           SELECT MAX(created_at) AS latest FROM doc_update WHERE doc_id = ?1 AND seq <= ?2)
         WHERE latest IS NOT NULL
         ON CONFLICT(doc_id) DO UPDATE SET edited_at = MAX(edited_at, excluded.edited_at)",
        params![doc_id, upto],
    )?;
    Ok(())
}

fn mark_indexed(tx: &Transaction, doc_id: &str, upto: i64) -> Result<(), CoreError> {
    tx.execute(
        "INSERT INTO index_state (doc_id, indexed_upto_seq) VALUES (?1, ?2)
         ON CONFLICT(doc_id) DO UPDATE SET indexed_upto_seq = excluded.indexed_upto_seq",
        params![doc_id, upto],
    )?;
    Ok(())
}

/// Stores a page's text and replaces its search row (same rowid as in `page_text`).
fn write_page(tx: &Transaction, page_id: &str, title: &str, body: &str) -> Result<(), CoreError> {
    tx.execute(
        "INSERT INTO page_text (page_id, title, body) VALUES (?1, ?2, ?3)
         ON CONFLICT(page_id) DO UPDATE SET title = excluded.title, body = excluded.body",
        params![page_id, title, body],
    )?;
    let rowid: i64 = tx.query_row(
        "SELECT rowid FROM page_text WHERE page_id = ?1",
        [page_id],
        |row| row.get(0),
    )?;
    let (title, body) = (normalize(title), normalize(body));
    tx.execute("DELETE FROM page_fts WHERE rowid = ?1", [rowid])?;
    tx.execute(
        "INSERT INTO page_fts (rowid, page_id, title, body) VALUES (?1, ?2, ?3, ?4)",
        params![rowid, page_id, title, body],
    )?;
    // The same text for searching parts of words (M14-4).
    tx.execute("DELETE FROM page_trigram WHERE rowid = ?1", [rowid])?;
    tx.execute(
        "INSERT INTO page_trigram (rowid, title, body) VALUES (?1, ?2, ?3)",
        params![rowid, title, body],
    )?;
    Ok(())
}

/// Brings titles in the search tables up to date with the page projection: renamed pages get
/// their new title, new pages a row of their own, permanently deleted pages are removed. Returns
/// the pages that got a row of their own: their text still has to be indexed.
fn sync_titles(tx: &Transaction) -> Result<Vec<String>, CoreError> {
    let changed: Vec<(String, String, String, bool)> = tx
        .prepare(
            "SELECT p.id, p.title, COALESCE(t.body, ''), t.page_id IS NULL FROM page p
             LEFT JOIN page_text t ON t.page_id = p.id
             WHERE t.page_id IS NULL OR t.title <> p.title",
        )?
        .query_map([], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
        })?
        .collect::<Result<_, _>>()?;
    let mut appeared = Vec::new();
    for (page_id, title, body, new) in changed {
        write_page(tx, &page_id, &title, &body)?;
        if new {
            appeared.push(page_id);
        }
    }
    let gone: Vec<(i64, String)> = tx
        .prepare(
            "SELECT t.rowid, t.page_id FROM page_text t
             WHERE NOT EXISTS (SELECT 1 FROM page p WHERE p.id = t.page_id)
               AND NOT EXISTS (SELECT 1 FROM record r WHERE r.id = t.page_id)",
        )?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    for (_, page_id) in gone {
        remove_page(tx, &page_id)?;
    }
    Ok(appeared)
}

/// Removes a page's text, search row, outgoing links and markers.
fn remove_page(tx: &Transaction, page_id: &str) -> Result<(), CoreError> {
    let rowid: Option<i64> = tx
        .query_row(
            "SELECT rowid FROM page_text WHERE page_id = ?1",
            [page_id],
            |row| row.get(0),
        )
        .optional()?;
    if let Some(rowid) = rowid {
        tx.execute("DELETE FROM page_fts WHERE rowid = ?1", [rowid])?;
        tx.execute("DELETE FROM page_trigram WHERE rowid = ?1", [rowid])?;
        tx.execute("DELETE FROM page_text WHERE rowid = ?1", [rowid])?;
    }
    tx.execute("DELETE FROM page_link WHERE src_page = ?1", [page_id])?;
    tx.execute("DELETE FROM block_marker WHERE page_id = ?1", [page_id])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use yrs::{GetString, Text, Transact};

    use super::*;
    use crate::update_log::DocKind;

    fn text_update(doc: &yrs::Doc, text: &str) -> Vec<u8> {
        let field = doc.get_or_insert_text("t");
        let mut txn = doc.transact_mut();
        field.push(&mut txn, text);
        txn.encode_update_v1()
    }

    #[test]
    fn a_page_changed_after_it_was_read_is_left_for_the_next_round() {
        let dir = tempfile::tempdir().unwrap();
        let mut conn = db::open(&dir.path().join("index.sqlite")).unwrap();
        update_log::create_doc(&conn, "p", DocKind::Page).unwrap();
        let doc = yrs::Doc::new();
        update_log::append(&mut conn, "p", &[text_update(&doc, "eins")], "d").unwrap();
        let upto = latest_seq(&conn, "p").unwrap();
        // Stored after the indexer read the page.
        update_log::append(&mut conn, "p", &[text_update(&doc, " zwei")], "d").unwrap();
        assert_eq!(
            doc.get_or_insert_text("t").get_string(&doc.transact()),
            "eins zwei"
        );

        let stale = PreparedPage {
            id: "p".into(),
            upto,
            prepared: Prepared::Page {
                content: crdt_text::PageContent::default(),
                record: None,
            },
        };
        let tx = conn.transaction().unwrap();
        store_page(&tx, &stale).unwrap();
        let indexed: Option<i64> = tx
            .query_row(
                "SELECT indexed_upto_seq FROM index_state WHERE doc_id = 'p'",
                [],
                |row| row.get(0),
            )
            .optional()
            .unwrap();
        // Not marked as indexed: the next round reads the page again with both changes.
        assert_eq!(indexed, None);
    }
}
