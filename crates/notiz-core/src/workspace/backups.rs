//! Backups of the database and the vault, their copy at the second place and restoring them.

use std::path::{Path, PathBuf};

use crate::attachments::AttachmentStore;
use crate::backup::{self, BackupEntry, BackupReason, BackupStore};
use crate::db;
use crate::error::CoreError;

use super::{DATABASE_FILE, VAULT_DIR, Workspace, lock_folder};

impl Workspace {
    /// When the newest backup was made (ms since the epoch), for the status bar (OFF-12).
    pub fn latest_backup_at(&self) -> Result<Option<i64>, CoreError> {
        let store = BackupStore::new(self.dir.join("backups"));
        Ok(store
            .list()?
            .into_iter()
            .map(|entry| entry.created_at)
            .max())
    }

    /// Takes a backup if anything changed since the newest backup (e.g. when the app quits).
    /// Returns the new backup, or `None` if nothing changed.
    pub fn backup_if_changed(&self) -> Result<Option<BackupEntry>, CoreError> {
        let store = BackupStore::new(self.dir.join("backups"));
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        let current = backup::change_counter(&reader)?;
        let newest = store
            .list()?
            .into_iter()
            .max_by_key(|entry| entry.created_at);
        if newest.is_some_and(|entry| entry.change_counter == current) {
            return Ok(None);
        }
        let entry = store.create(&reader, BackupReason::Regular)?;
        store.rotate(db::now_ms())?;
        Ok(Some(entry))
    }

    /// Verified backups, newest first (SET-06).
    pub fn backups(&self) -> Result<Vec<BackupEntry>, CoreError> {
        let mut backups = BackupStore::new(self.dir.join("backups")).list()?;
        backups.reverse();
        Ok(backups)
    }

    /// Checks a backup the way a restore would need it: complete, unchanged, readable (SET-06).
    pub fn verify_backup(&self, file: &str) -> Result<BackupEntry, CoreError> {
        let store = BackupStore::new(self.dir.join("backups"));
        let entry = find_backup(&store, file)?;
        store.verify(&entry)?;
        Ok(entry)
    }

    /// Copies the vault, if there is one and this state is not there yet, into the backups below
    /// `root` – the workspace folder itself or its folder at the second place. The copy is as
    /// encrypted as the vault. Returns whether it copied.
    pub fn backup_vault(&self, root: &Path) -> Result<bool, CoreError> {
        self.vault()
            .copy_to_backups(&root.join("backups").join(VAULT_DIR))
    }

    /// Removes the vault's copies below `root` except the current state (after the master
    /// password changed; the interface asks before). Returns how many.
    pub fn remove_old_vault_backups(&self, root: &Path) -> Result<usize, CoreError> {
        self.vault()
            .remove_old_backups(&root.join("backups").join(VAULT_DIR))
    }

    /// Copies the newest backup and every attachment to a second place (OFF-05), where the same
    /// rotation applies (it only ever removes backups it copied itself).
    pub fn mirror_backups(&self, target: &Path) -> Result<MirrorReport, CoreError> {
        let store = BackupStore::new(self.dir.join("backups"));
        let Some(newest) = store
            .list()?
            .into_iter()
            .max_by_key(|entry| entry.created_at)
        else {
            return Ok(MirrorReport::default());
        };
        let mirror = BackupStore::new(target.join("backups"));
        let backup = mirror.add_copy(&store, &newest)?;
        mirror.rotate(db::now_ms())?;
        // A database backup alone could not show images: attachments live next to it.
        let attachments = self
            .attachments
            .copy_missing_to(&AttachmentStore::new(target.join("attachments")))?;
        Ok(MirrorReport {
            backup,
            attachments,
        })
    }

    /// Replaces the database of the closed workspace in `dir` with one of its backups. The state
    /// before is copied to `recovered/` first; its path is returned. Fails while it is open.
    pub fn restore_backup(dir: &Path, file: &str) -> Result<PathBuf, CoreError> {
        let _lock = lock_folder(dir)?;
        let store = BackupStore::new(dir.join("backups"));
        let entry = find_backup(&store, file)?;
        backup::restore(
            &store,
            &entry,
            &dir.join(DATABASE_FILE),
            &dir.join("recovered"),
        )
    }
}

/// What [`Workspace::mirror_backups`] copied.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MirrorReport {
    pub backup: bool,
    pub attachments: usize,
}

fn find_backup(store: &BackupStore, file: &str) -> Result<BackupEntry, CoreError> {
    store
        .list()?
        .into_iter()
        .find(|entry| entry.file == file)
        .ok_or_else(|| CoreError::CorruptBackup(file.to_owned()))
}
