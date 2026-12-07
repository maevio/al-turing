//! An open workspace: one folder with the database, attachments and backups (ARCHITECTURE §1).
//!
//! [`Workspace::open`] runs the start-up sequence in a safe order: lock the folder against a second
//! app instance, clean up interrupted writes, open (and if damaged, restore) the database, replay the
//! emergency journal and only then start the writer thread.

use std::fs::{self, File, TryLockError};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use yrs::{Map, ReadTxn, Transact};

use rusqlite::Connection;

use crate::atomic;
use crate::attachments::AttachmentStore;
use crate::backup::{BackupEntry, BackupStore};
use crate::db;
use crate::enigma::VaultStore;
use crate::error::{CoreError, ErrorKind};
use crate::indexer::Indexer;
use crate::integrity::IntegrityCheck;
use crate::journal::{self, Journal, ReplayReport, SaveOutcome};
use crate::projection;
use crate::recovery::{self, RecoveryReport};
use crate::salvage::{self, SalvageReport};
use crate::update_log::{self, DocKind};
use crate::versioner::Versioner;
use crate::watch::FileGuard;
use crate::writer::{self, Writer, WriterThread};

mod backups;
mod files;
mod finding;
mod outside;
mod records;
mod transfer;
mod versions;

pub use backups::MirrorReport;
pub use outside::{MergeReport, RecoverError, Recovered};

pub const DATABASE_FILE: &str = "workspace.sqlite";
/// Folder of the password vault inside the workspace folder and inside its backups.
pub const VAULT_DIR: &str = "enigma";
const MAX_NAME_CHARS: usize = 255;
const MAX_MIME_CHARS: usize = 127;
pub(crate) const LOCK_FILE: &str = ".lock";
/// Format version of the page tree; must match `SCHEMA_VERSION` in features/workspace/tree.ts.
const TREE_SCHEMA_VERSION: i64 = 1;

/// What happened during start-up; the UI reports anything unusual (BH-SAVE-07, DS-T06).
#[derive(Debug, Default)]
pub struct StartupReport {
    pub recovery: Option<RecoveryReport>,
    /// What could still be taken over from the damaged database after a recovery (M5-10).
    pub salvage: Option<SalvageReport>,
    /// The database file was missing and this backup was restored in its place.
    pub restored_missing_database: Option<BackupEntry>,
    pub replay: ReplayReport,
    /// Set when the journal could not be replayed; it is kept and retried on the next start.
    pub replay_error: Option<String>,
    pub removed_temp_files: usize,
}

impl StartupReport {
    /// Whether the user has to be told about the start (backup restored, saves taken over).
    pub fn is_noteworthy(&self) -> bool {
        self.recovery.is_some()
            || self.restored_missing_database.is_some()
            || self.replay.entries > 0
            || self.replay_error.is_some()
    }
}

/// When the integrity check of the database runs (D-63).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartCheck {
    /// In the background while the app opens; writes wait for its result.
    Background,
    /// Before anything else, as after damage was found while the app ran.
    First,
}

pub struct Workspace {
    dir: PathBuf,
    workspace_id: String,
    workspace_doc_id: String,
    device_id: String,
    writer: Writer,
    writer_thread: Mutex<Option<WriterThread>>,
    reader: Mutex<Connection>,
    journal: Journal,
    attachments: AttachmentStore,
    indexer: Indexer,
    versioner: Versioner,
    guard: Arc<FileGuard>,
    integrity: Arc<IntegrityCheck>,
    startup: StartupReport,
    /// The start-up report is shown once (see [`Workspace::take_startup_notice`]).
    startup_reported: AtomicBool,
    /// Removes leftover temp files of attachments after the start; joined when closing.
    cleanup: Mutex<Option<std::thread::JoinHandle<Result<usize, CoreError>>>>,
    // Held for the lifetime of the workspace; the OS releases the lock when the file is closed.
    _lock: File,
}

impl Workspace {
    /// Opens the workspace in `dir`. `journal_dir` must be a second location outside `dir`.
    /// The integrity check runs in the background while the app opens (D-63).
    pub fn open(dir: &Path, journal_dir: &Path) -> Result<Workspace, CoreError> {
        Workspace::open_with(dir, journal_dir, StartCheck::Background)
    }

    pub fn open_with(
        dir: &Path,
        journal_dir: &Path,
        check: StartCheck,
    ) -> Result<Workspace, CoreError> {
        match Workspace::open_inner(dir, journal_dir, check) {
            // Reading an unchecked file can run into damage before the check does: then do what a
            // start with the check first does (recovery from the newest backup).
            Err(error) if check == StartCheck::Background && error.kind() == ErrorKind::Damaged => {
                Workspace::open_inner(dir, journal_dir, StartCheck::First)
            }
            other => other,
        }
    }

    fn open_inner(
        dir: &Path,
        journal_dir: &Path,
        check: StartCheck,
    ) -> Result<Workspace, CoreError> {
        fs::create_dir_all(dir)?;
        let lock = lock_folder(dir)?;
        let attachments = AttachmentStore::new(dir.join("attachments"));
        let mut startup = StartupReport {
            removed_temp_files: atomic::remove_temp_files(dir)?,
            ..StartupReport::default()
        };

        let database = dir.join(DATABASE_FILE);
        let backups = BackupStore::new(dir.join("backups"));
        if !database.exists()
            && let Some(entry) = recovery::latest_valid_backup(&backups)?
        {
            // The database vanished (e.g. removed by a sync tool) but backups exist: never start
            // silently with an empty workspace; restore the newest backup and report it.
            let bytes = fs::read(backups.path_of(&entry)?)?;
            atomic::write(&database, &bytes)?;
            startup.restored_missing_database = Some(entry);
        }
        let opened = if check == StartCheck::First || startup.restored_missing_database.is_some() {
            db::open(&database).map(|conn| (conn, true))
        } else {
            db::open_unchecked(&database)
        };
        let recover = |startup: &mut StartupReport| -> Result<Connection, CoreError> {
            let recovered =
                recovery::restore_latest_backup(&database, &backups, &dir.join("recovered"))?;
            let mut conn = db::open(&database)?;
            // Before the journal is replayed: its saves may build on changes only the damaged
            // file has (R-25).
            let device_id = required_meta(&conn, "device_id")?;
            startup.salvage = Some(salvage::salvage(
                &mut conn,
                &recovered.damaged_files.join(DATABASE_FILE),
                &device_id,
                recovered.restored_backup.is_none(),
            ));
            startup.recovery = Some(recovered);
            Ok(conn)
        };
        let (mut conn, mut checked) = match opened {
            Ok(opened) => opened,
            Err(CoreError::DatabaseDamaged(_)) => (recover(&mut startup)?, true),
            Err(error) => return Err(error),
        };
        // Starting writes something (saves kept in the journal, a missing page tree): that only
        // goes into a checked file, so here the check cannot wait.
        let journal_of = |conn: &Connection| -> Result<Journal, CoreError> {
            let workspace_id = required_meta(conn, "workspace_id")?;
            Ok(Journal::new(
                journal_dir.join(format!("{workspace_id}.journal")),
            ))
        };
        let mut journal = journal_of(&conn)?;
        if !checked
            && (!journal.is_empty()? || db::meta_value(&conn, "workspace_doc_id")?.is_none())
        {
            match db::quick_check(&conn) {
                Ok(()) => {}
                Err(CoreError::DatabaseDamaged(_)) => {
                    drop(conn);
                    conn = recover(&mut startup)?;
                    journal = journal_of(&conn)?;
                }
                Err(error) => return Err(error),
            }
            checked = true;
        }

        let workspace_id = required_meta(&conn, "workspace_id")?;
        let device_id = required_meta(&conn, "device_id")?;
        // A journal that cannot be replayed yet (e.g. disk still full) stays untouched for the next
        // start; it must not keep the app from opening.
        match journal::replay(&mut conn, &journal) {
            Ok(report) => startup.replay = report,
            Err(error) => startup.replay_error = Some(error.to_string()),
        }

        let workspace_doc_id = ensure_workspace_doc(&mut conn)?;
        let reader = db::open_reader(&database)?;
        // From here on every write first checks that no other program replaced the file.
        let guard = Arc::new(FileGuard::new(&database, &conn)?);
        let integrity = if checked {
            IntegrityCheck::passed()
        } else {
            IntegrityCheck::start(&database)?
        };
        let (writer, writer_thread) =
            writer::start_guarded(conn, Some(Arc::clone(&guard)), Some(Arc::clone(&integrity)))?;
        // Catches up with changes made while it was not running, then follows every save.
        let indexer = Indexer::start(&database, writer.clone(), workspace_doc_id.clone())?;
        let versioner = Versioner::start(writer.clone())?;
        // Leftovers of interrupted attachment writes: for large workspaces thousands of folders to
        // look through (0.4 s for 20,000 attachments), so in the background; they are harmless.
        let attachments_root = dir.join("attachments");
        let cleanup = std::thread::Builder::new()
            .name("temp-cleanup".into())
            .spawn(move || AttachmentStore::new(attachments_root).remove_stale_temp_files())?;
        Ok(Workspace {
            dir: dir.to_path_buf(),
            workspace_id,
            workspace_doc_id,
            device_id,
            writer,
            writer_thread: Mutex::new(Some(writer_thread)),
            reader: Mutex::new(reader),
            journal,
            attachments,
            indexer,
            versioner,
            guard,
            integrity,
            startup,
            startup_reported: AtomicBool::new(false),
            cleanup: Mutex::new(Some(cleanup)),
            _lock: lock,
        })
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn workspace_id(&self) -> &str {
        &self.workspace_id
    }

    /// Id of this device; every stored change carries it (CONCEPTS G4).
    pub fn device_id(&self) -> &str {
        &self.device_id
    }

    /// Id of the CRDT document that holds the page tree (ARCHITECTURE §3.2).
    pub fn workspace_doc_id(&self) -> &str {
        &self.workspace_doc_id
    }

    /// Rebuilds the `page` table from the workspace document (D-08: projections are disposable).
    pub fn rebuild_page_projection(&self) -> Result<usize, CoreError> {
        let doc_id = self.workspace_doc_id.clone();
        self.writer
            .run(move |conn| projection::rebuild_pages(conn, &doc_id))
    }

    pub fn startup_report(&self) -> &StartupReport {
        &self.startup
    }

    /// The start-up report the first time it is asked for, if there is something to tell.
    pub fn take_startup_notice(&self) -> Option<&StartupReport> {
        (self.startup.is_noteworthy() && !self.startup_reported.swap(true, Ordering::SeqCst))
            .then_some(&self.startup)
    }

    /// The integrity check of this opening; it may still be running.
    pub fn integrity(&self) -> Arc<IntegrityCheck> {
        Arc::clone(&self.integrity)
    }

    /// After the background check found damage: closes and opens again with the check first, which
    /// moves the damaged file aside, restores the newest valid backup and takes over the saves kept
    /// in the journal meanwhile (DS-T06). The new workspace's start-up report says what happened.
    pub fn reopen_after_damage(self, journal_dir: &Path) -> Result<Workspace, CoreError> {
        let dir = self.dir.clone();
        self.close()?;
        Workspace::open_with(&dir, journal_dir, StartCheck::First)
    }

    /// Creates a new document and returns its id.
    pub fn create_doc(&self, kind: DocKind) -> Result<String, CoreError> {
        let id = update_log::new_id();
        let new_id = id.clone();
        self.writer
            .run(move |conn| update_log::create_doc(conn, &new_id, kind))?;
        Ok(id)
    }

    /// Stores updates durably, falling back to the emergency journal (see [`journal::save`]).
    pub fn save_updates(
        &self,
        doc_id: &str,
        updates: Vec<Vec<u8>>,
    ) -> Result<SaveOutcome, CoreError> {
        let outcome = journal::save(
            &self.writer,
            &self.journal,
            doc_id,
            updates,
            &self.device_id,
        )?;
        // Journal-only changes reach the index after the next start's replay.
        if matches!(outcome, SaveOutcome::Saved { .. }) {
            self.indexer.changed(doc_id);
            // The tree has no version history of its own; its pages do.
            if doc_id != self.workspace_doc_id {
                self.versioner.changed(doc_id);
            }
        }
        Ok(outcome)
    }

    /// Current state of a document as one update.
    pub fn load_state(&self, doc_id: &str) -> Result<Vec<u8>, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        update_log::load_state(&reader, doc_id)
    }

    /// The workspace's name (`meta.name` of the page tree), if it has one yet.
    pub fn name(&self) -> Result<Option<String>, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        let tree = update_log::load_doc(&reader, &self.workspace_doc_id)?;
        let txn = tree.transact();
        Ok(txn
            .get_map("meta")
            .and_then(|meta| meta.get(&txn, "name"))
            .and_then(|name| match name {
                yrs::Out::Any(yrs::Any::String(name)) => Some(name.to_string()),
                _ => None,
            }))
    }

    /// Gives a new workspace its name, as the app does on its first start (`initWorkspace` in
    /// features/workspace/tree.ts). A workspace that has its fields already stays as it is.
    pub fn init_meta(&self, name: &str) -> Result<bool, CoreError> {
        let tree_id = self.workspace_doc_id.clone();
        let device = self.device_id.clone();
        let name = name.to_owned();
        self.writer.run(move |conn| {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            let tree = update_log::load_doc(&tx, &tree_id)?;
            let before = tree.transact().state_vector();
            let meta = tree.get_or_insert_map("meta");
            {
                let mut txn = tree.transact_mut();
                if meta.contains_key(&txn, "schemaVersion") {
                    return Ok(false);
                }
                meta.insert(
                    &mut txn,
                    "schemaVersion",
                    yrs::Any::from(TREE_SCHEMA_VERSION),
                );
                meta.insert(&mut txn, "name", yrs::Any::from(name.as_str()));
                meta.insert(&mut txn, "createdAt", yrs::Any::from(db::now_ms() as f64));
            }
            let change = tree.transact().encode_state_as_update_v1(&before);
            update_log::append_in(&tx, &tree_id, &[change], &device)?;
            tx.commit()?;
            Ok(true)
        })
    }

    /// The password vault of this workspace (ENIGMA, docs/ENIGMA.md §4): a folder of its own next
    /// to the database, never part of it.
    pub fn vault(&self) -> VaultStore {
        VaultStore::new(self.dir.join(VAULT_DIR))
    }

    /// Folder of the encrypted mail store (docs/MAIL.md §4).
    pub fn mail_dir(&self) -> PathBuf {
        self.dir.join(crate::mail::MAIL_DIR)
    }

    /// Waits for all queued writes and closes the database. Further calls fail with `WriterStopped`.
    pub fn close(self) -> Result<(), CoreError> {
        let thread = self
            .writer_thread
            .lock()
            .map_err(|_| CoreError::WriterStopped)?
            .take();
        // Both write through the writer thread, so they stop first. Closing leaves every page:
        // the versioner stores the pending version points.
        self.versioner.stop();
        self.indexer.stop();
        // Close the reader first: the writing connection must be the last one, because only the last
        // connection checkpoints the WAL into the main file and removes it on a clean shutdown.
        drop(self.reader);
        drop(self.writer);
        let joined = match thread {
            Some(thread) => thread.join(),
            None => Ok(()),
        };
        self.integrity.stop();
        // Best effort: what is left now is removed at the next start.
        if let Some(cleanup) = self
            .cleanup
            .lock()
            .ok()
            .and_then(|mut cleanup| cleanup.take())
        {
            let _ = cleanup.join();
        }
        joined
    }
}

fn truncate(text: &str, max_chars: usize) -> String {
    text.chars().take(max_chars).collect()
}

/// Exclusive lock on `<dir>/.lock`: a second app instance gets `WorkspaceInUse` (BH-SAVE-10).
fn lock_folder(dir: &Path) -> Result<File, CoreError> {
    let file = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join(LOCK_FILE))?;
    match file.try_lock() {
        Ok(()) => Ok(file),
        Err(TryLockError::WouldBlock) => Err(CoreError::WorkspaceInUse),
        Err(TryLockError::Error(error)) => Err(error.into()),
    }
}

/// Creates the workspace document on first start and remembers its id in `meta`.
fn ensure_workspace_doc(conn: &mut Connection) -> Result<String, CoreError> {
    if let Some(id) = db::meta_value(conn, "workspace_doc_id")? {
        return Ok(id);
    }
    let id = update_log::new_id();
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    update_log::create_doc(&tx, &id, DocKind::Workspace)?;
    tx.execute(
        "INSERT INTO meta (key, value) VALUES ('workspace_doc_id', ?1)",
        [&id],
    )?;
    tx.commit()?;
    Ok(id)
}

fn required_meta(conn: &Connection, key: &str) -> Result<String, CoreError> {
    db::meta_value(conn, key)?.ok_or_else(|| CoreError::DatabaseDamaged(format!("missing {key}")))
}
