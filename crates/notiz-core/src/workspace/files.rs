//! Attachments of a workspace: storing, uploading, reading and cleaning up unused files.

use std::collections::BTreeSet;
use std::path::Path;

use crate::attachments::{self, AttachmentInfo, AttachmentStore};
use crate::backup::BackupStore;
use crate::cleanup;
use crate::db;
use crate::error::CoreError;
use crate::inventory::{self, InventoryReport};

use super::{DATABASE_FILE, MAX_MIME_CHARS, MAX_NAME_CHARS, Workspace, truncate};

impl Workspace {
    pub fn attachments(&self) -> &AttachmentStore {
        &self.attachments
    }

    /// Stores a file byte for byte (MED-03) and registers it. The file is durable before its row is
    /// written, so a row never points to a missing file; a file without a row is harmless.
    pub fn put_attachment(
        &self,
        bytes: &[u8],
        mime: &str,
        original_name: Option<&str>,
    ) -> Result<AttachmentInfo, CoreError> {
        let info = self.attachments.put(bytes)?;
        // The UI supplies type and name; keep them to sensible lengths.
        let mime = truncate(mime, MAX_MIME_CHARS);
        let name = original_name.map(|name| truncate(name, MAX_NAME_CHARS));
        let row = info.clone();
        let file = self.attachments.path_of(&info.hash)?;
        let still_there = self.writer.run(move |conn| {
            attachments::record(conn, &row, &mime, name.as_deref())?;
            // On the writer thread, after any cleanup that ran before (D-67).
            Ok(file.exists())
        })?;
        // A cleanup removed the very same content between storing and recording: store it again.
        // No later cleanup can take it now – recording cleared its "unused" note.
        if !still_there {
            self.attachments.put(bytes)?;
        }
        Ok(info)
    }

    /// Looks for attachments nothing refers to any more and notes since when (D-67). Reads the
    /// pages, versions and every kept backup on connections of its own; `cache` keeps what each
    /// backup refers to. Takes seconds for large workspaces: run it in the background.
    pub fn scan_attachments(
        &self,
        cache: Option<&Path>,
        now: i64,
    ) -> Result<cleanup::UnusedAttachments, CoreError> {
        let used = self.attachment_references(cache)?;
        self.writer.run(move |conn| {
            cleanup::record(conn, &used, now)?;
            cleanup::report(conn, now)
        })
    }

    /// What the last scan found, without scanning.
    pub fn unused_attachments(&self, now: i64) -> Result<cleanup::UnusedAttachments, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        cleanup::report(&reader, now)
    }

    /// Deletes the attachments unused for 90 days – only on the user's confirmation. Scans again
    /// first, so nothing that came back into use since the last scan is touched: the backups
    /// before (they do not change), the pages and versions in the same job on the writer thread as
    /// the deletion – no save can come in between (review M6). Saves wait meanwhile; this happens
    /// only on the user's explicit request.
    pub fn delete_unused_attachments(
        &self,
        cache: Option<&Path>,
        now: i64,
    ) -> Result<cleanup::Deleted, CoreError> {
        let backups = BackupStore::new(self.dir.join("backups"));
        let mut used = cleanup::references_in_backups(&backups, cache)?;
        let store = AttachmentStore::new(self.dir.join("attachments"));
        self.writer.run(move |conn| {
            used.extend(cleanup::references_in(conn)?);
            cleanup::record(conn, &used, now)?;
            cleanup::delete_due(conn, &store, now)
        })
    }

    fn attachment_references(&self, cache: Option<&Path>) -> Result<BTreeSet<String>, CoreError> {
        let conn = db::open_reader(&self.dir.join(DATABASE_FILE))?;
        let mut used = cleanup::references_in(&conn)?;
        let backups = BackupStore::new(self.dir.join("backups"));
        used.extend(cleanup::references_in_backups(&backups, cache)?);
        Ok(used)
    }

    /// Checks the database and every attachment, on request (OFF-06, D-128). Reads only, on a
    /// connection of its own; takes seconds to minutes for large workspaces.
    pub fn check_inventory(&self, now: i64) -> Result<InventoryReport, CoreError> {
        let conn = db::open_reader(&self.dir.join(DATABASE_FILE))?;
        inventory::check(&conn, &self.attachments, now)
    }

    /// Starts storing a large file that arrives in pieces (M6-4, D-68).
    pub fn begin_upload(&self) -> Result<attachments::Upload, CoreError> {
        self.attachments.begin_upload()
    }

    /// Stores a file that arrived in pieces under its hash and registers it, like
    /// [`Workspace::put_attachment`].
    pub fn finish_upload(
        &self,
        upload: attachments::Upload,
        mime: &str,
        original_name: Option<&str>,
    ) -> Result<AttachmentInfo, CoreError> {
        let info = upload.finish()?;
        let mime = truncate(mime, MAX_MIME_CHARS);
        let name = original_name.map(|name| truncate(name, MAX_NAME_CHARS));
        let row = info.clone();
        let file = self.attachments.path_of(&info.hash)?;
        self.writer.run(move |conn| {
            // A cleanup on this thread may have removed the very same content just now (D-67):
            // then nothing is recorded, and the file has to be inserted again.
            if !file.exists() {
                return Err(CoreError::AttachmentNotFound(row.hash.clone()));
            }
            attachments::record(conn, &row, &mime, name.as_deref())
        })?;
        Ok(info)
    }

    /// An attachment's bytes (checked against the hash) and its media type.
    pub fn attachment(&self, hash: &str) -> Result<(String, Vec<u8>), CoreError> {
        let bytes = self.attachments.get(hash)?;
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        let mime = attachments::mime_of(&reader, hash)?
            .unwrap_or_else(|| attachments::UNKNOWN_MIME.to_owned());
        Ok((mime, bytes))
    }

    /// Size, type and original name of a stored attachment, if it is registered.
    pub fn attachment_details(
        &self,
        hash: &str,
    ) -> Result<Option<attachments::AttachmentDetails>, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        attachments::details_of(&reader, hash)
    }
}
