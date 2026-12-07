//! Changes from outside the app: detecting them, keeping an own copy and merging (BH-SAVE-09).

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::backup;
use crate::db;
use crate::error::CoreError;
use crate::update_log::{self, DocKind, Merged};
use crate::watch::OutsideChange;

use super::Workspace;

impl Workspace {
    /// What other programs did to the database file (BH-SAVE-09), checked right now.
    pub fn check_outside_changes(&self) -> OutsideChange {
        // An empty write job runs the writer's check; refused while the file is replaced.
        let _ = self.writer.run(|_| Ok(()));
        self.guard.status()
    }

    /// The app has shown what another program wrote; only new writes count again.
    pub fn acknowledge_outside_writes(&self) {
        self.guard.acknowledge_written();
    }

    /// Copies the database as this workspace sees it to `target`. After another program replaced
    /// the file, the open connections still read the old one: this saves it before it is closed.
    pub fn save_own_state(&self, target: &Path) -> Result<(), CoreError> {
        if let Some(folder) = target.parent() {
            fs::create_dir_all(folder)?;
        }
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        backup::copy_database(&reader, target)?;
        crate::atomic::sync_file(target)?;
        Ok(())
    }

    /// Brings every document of another workspace database into this one (CRDT merge): documents
    /// it lacks are added, of the others only what this one does not have yet is appended. Nothing
    /// here is removed or replaced. Attachment rows come along; the files live in the same folder.
    pub fn merge_from(&self, other: &Path) -> Result<MergeReport, CoreError> {
        let source = rusqlite::Connection::open_with_flags(
            other,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        )?;
        let documents: Vec<(String, String)> = source
            .prepare("SELECT id, kind FROM doc ORDER BY id")?
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect::<Result<_, _>>()?;
        let mut states = Vec::with_capacity(documents.len());
        for (id, kind) in documents {
            let doc = update_log::load_doc(&source, &id)?;
            states.push((id, kind, doc));
        }
        type AttachmentRow = (String, i64, String, Option<String>, i64);
        let attachments: Vec<AttachmentRow> = source
            .prepare("SELECT hash, size, mime, original_name, created_at FROM attachment")?
            .query_map([], |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            })?
            .collect::<Result<_, _>>()?;
        let device = self.device_id.clone();
        self.writer.run(move |conn| {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            let mut report = MergeReport::default();
            for (id, kind, other_doc) in &states {
                let kind =
                    DocKind::parse(kind).ok_or_else(|| CoreError::UnknownDocument(id.clone()))?;
                match update_log::merge_into(&tx, id, kind, other_doc, &device)? {
                    Merged::Added => report.added += 1,
                    Merged::Changed => report.merged += 1,
                    Merged::Unchanged => {}
                }
            }
            for (hash, size, mime, name, created_at) in &attachments {
                tx.execute(
                    "INSERT OR IGNORE INTO attachment (hash, size, mime, original_name, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5)",
                    rusqlite::params![hash, size, mime, name, created_at],
                )?;
            }
            tx.commit()?;
            Ok(report)
        })
    }

    /// After another program replaced the database file (BH-SAVE-09): keeps this workspace's own
    /// state as a copy in `recovered/`, closes, moves its own leftover log files aside, opens the
    /// file now in place (which also replays the journal with the saves refused meanwhile) and
    /// merges the own state into it. Both states end up together, the own one is kept as well.
    pub fn reopen_after_replacement(
        self,
        journal_dir: &Path,
    ) -> Result<(Workspace, Recovered), RecoverError> {
        let dir = self.dir.clone();
        let own = dir.join("recovered").join(format!(
            "{}-own-state.sqlite",
            backup::timestamp_name(db::now_ms())
        ));
        if let Err(error) = self.save_own_state(&own) {
            return Err(RecoverError {
                workspace: Some(Box::new(self)),
                error,
            });
        }
        let guard = Arc::clone(&self.guard);
        if let Err(error) = self.close() {
            return Err(RecoverError {
                workspace: None,
                error,
            });
        }
        // Our log files stayed behind the replaced file (SQLite does not fold them into a moved
        // file). Read with the new file they would show our pages instead of its own: move them
        // next to the own copy; the copy already holds everything they contain.
        for leftover in guard.own_leftovers() {
            let suffix = leftover
                .to_string_lossy()
                .rsplit('-')
                .next()
                .unwrap_or("log")
                .to_owned();
            let mut target = own.as_os_str().to_owned();
            target.push(format!("-{suffix}"));
            if let Err(error) = fs::rename(&leftover, PathBuf::from(target)) {
                return Err(RecoverError {
                    workspace: None,
                    error: error.into(),
                });
            }
        }
        let reopened = Workspace::open(&dir, journal_dir).map_err(|error| RecoverError {
            workspace: None,
            error,
        })?;
        match reopened.merge_from(&own) {
            Ok(merge) => Ok((
                reopened,
                Recovered {
                    own_copy: own,
                    merge,
                },
            )),
            Err(error) => Err(RecoverError {
                workspace: Some(Box::new(reopened)),
                error,
            }),
        }
    }
}

/// What [`Workspace::merge_from`] brought in.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeReport {
    /// Documents only the other database had.
    pub added: usize,
    /// Documents both had, where the other one held changes this one lacked.
    pub merged: usize,
}

/// Result of [`Workspace::reopen_after_replacement`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Recovered {
    /// Copy of the workspace as it was before the file was replaced.
    pub own_copy: PathBuf,
    pub merge: MergeReport,
}

/// Why [`Workspace::reopen_after_replacement`] failed, with the workspace that is open now (the
/// old one if nothing was closed yet, the reopened one if only merging failed).
pub struct RecoverError {
    pub workspace: Option<Box<Workspace>>,
    pub error: CoreError,
}

impl std::fmt::Debug for RecoverError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "RecoverError({})", self.error)
    }
}
