//! Versions of documents (snapshots) and the policy for automatic ones.

use rusqlite::OptionalExtension;

use crate::error::CoreError;
use crate::snapshot::{self, SnapshotKind, VersionInfo};
use crate::versioner::VersionPolicy;

use super::{Workspace, truncate};

impl Workspace {
    /// The versions of a page, newest first (OFF-03).
    pub fn list_versions(&self, doc_id: &str) -> Result<Vec<VersionInfo>, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        snapshot::list_versions(&reader, doc_id)
    }

    /// The full state of one version, as one update (for preview and restore).
    pub fn load_version(&self, doc_id: &str, version_id: i64) -> Result<Vec<u8>, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        snapshot::version_state(&reader, doc_id, version_id)?
            .ok_or(CoreError::UnknownVersion(version_id))
    }

    /// Stores a version of the current state now: one the user named, or the one taken right
    /// before a restore (D-21). The label is cut to 100 characters.
    pub fn create_version(
        &self,
        doc_id: &str,
        kind: SnapshotKind,
        label: Option<&str>,
    ) -> Result<VersionInfo, CoreError> {
        let id = doc_id.to_owned();
        let label = label
            .map(str::trim)
            .filter(|label| !label.is_empty())
            .map(|label| truncate(label, 100));
        let stored_label = label.clone();
        let info = self.writer.run(move |conn| {
            let exists = conn
                .query_row("SELECT 1 FROM doc WHERE id = ?1", [&id], |_| Ok(()))
                .optional()?
                .is_some();
            if !exists {
                return Err(CoreError::UnknownDocument(id));
            }
            snapshot::create(conn, &id, kind, stored_label.as_deref())
        })?;
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        snapshot::list_versions(&reader, doc_id)?
            .into_iter()
            .find(|version| version.id == info.id)
            .ok_or(CoreError::UnknownVersion(info.id))
    }

    /// Stores an automatic version now if the page changed since its last one (leaving the
    /// page, BH-SAVE-08). True if a version was stored.
    pub fn version_point(&self, doc_id: &str) -> Result<bool, CoreError> {
        self.versioner.version_point(doc_id)
    }

    /// When automatic versions are stored (tests; later a setting, SET-07).
    pub fn set_version_policy(&self, policy: VersionPolicy) {
        self.versioner.set_policy(policy);
    }

    /// Why the last automatic version could not be stored, if it could not.
    pub fn version_error(&self) -> Option<String> {
        self.versioner.last_error()
    }
}
