//! Content-addressed attachment store (MED-03): files are stored byte for byte under their
//! SHA-256 hash, written atomically, deduplicated and verified on every read.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, OptionalExtension, params};
use sha2::{Digest, Sha256};

use crate::atomic;
use crate::db::now_ms;
use crate::error::CoreError;

/// Media type for attachments whose type was never recorded.
pub const UNKNOWN_MIME: &str = "application/octet-stream";

/// Hash and size of a stored attachment.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AttachmentInfo {
    pub hash: String,
    pub size: u64,
}

/// The `attachments/` folder of a workspace: `attachments/ab/cd/<hash>`.
pub struct AttachmentStore {
    root: PathBuf,
}

impl AttachmentStore {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        AttachmentStore { root: root.into() }
    }

    /// Stores `bytes` unchanged. Identical content is stored only once. The file is durable before
    /// this returns; record it in the database afterwards with [`record`] (file first, then row).
    pub fn put(&self, bytes: &[u8]) -> Result<AttachmentInfo, CoreError> {
        let hash = sha256_hex(bytes);
        let path = self.path_of(&hash)?;
        let already_stored = path.exists() && self.verify(&hash)?;
        if !already_stored {
            atomic::write(&path, bytes)?;
        }
        Ok(AttachmentInfo {
            hash,
            size: bytes.len() as u64,
        })
    }

    /// Starts storing a file that arrives in pieces (M6-4, D-68); see [`Upload`].
    pub fn begin_upload(&self) -> Result<Upload, CoreError> {
        fs::create_dir_all(&self.root)?;
        let temp = atomic::temp_path(&self.root);
        let file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)?;
        Ok(Upload {
            store: AttachmentStore::new(self.root.clone()),
            temp,
            file: Some(file),
            hasher: Sha256::new(),
            size: 0,
        })
    }

    /// Reads an attachment and checks that it still matches its hash.
    pub fn get(&self, hash: &str) -> Result<Vec<u8>, CoreError> {
        let path = self.path_of(hash)?;
        let bytes = match fs::read(&path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Err(CoreError::AttachmentNotFound(hash.to_owned()));
            }
            Err(error) => return Err(error.into()),
        };
        if sha256_hex(&bytes) != hash {
            return Err(CoreError::CorruptAttachment(hash.to_owned()));
        }
        Ok(bytes)
    }

    /// True if the file exists and its content matches the hash.
    pub fn verify(&self, hash: &str) -> Result<bool, CoreError> {
        match self.get(hash) {
            Ok(_) => Ok(true),
            Err(CoreError::CorruptAttachment(_) | CoreError::AttachmentNotFound(_)) => Ok(false),
            Err(error) => Err(error),
        }
    }

    /// Location of an attachment. Only well-formed hashes become paths (no path traversal).
    pub fn path_of(&self, hash: &str) -> Result<PathBuf, CoreError> {
        if !is_valid_hash(hash) {
            return Err(CoreError::InvalidAttachmentId(hash.to_owned()));
        }
        Ok(self.root.join(&hash[0..2]).join(&hash[2..4]).join(hash))
    }

    /// Deletes a stored file; only the cleanup of unused attachments does this, after the user
    /// confirmed it (D-67). A file that is gone already counts as deleted.
    pub(crate) fn remove(&self, hash: &str) -> Result<(), CoreError> {
        let path = self.path_of(hash)?;
        match fs::metadata(&path) {
            Ok(metadata) => {
                // Windows refuses to delete read-only files.
                let mut permissions = metadata.permissions();
                if permissions.readonly() {
                    #[allow(clippy::permissions_set_readonly_false)]
                    permissions.set_readonly(false);
                    fs::set_permissions(&path, permissions)?;
                }
                fs::remove_file(&path)?;
                Ok(())
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.into()),
        }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Copies every attachment `other` does not have yet (e.g. to a second backup place); each one
    /// is checked against its hash on the way. Attachments never change, so nothing is replaced.
    /// Returns how many were copied.
    pub fn copy_missing_to(&self, other: &AttachmentStore) -> Result<usize, CoreError> {
        let mut copied = 0;
        for first in subfolders(&self.root)? {
            for second in subfolders(&first)? {
                for entry in fs::read_dir(&second)? {
                    let entry = entry?;
                    let name = entry.file_name().to_string_lossy().into_owned();
                    if !is_valid_hash(&name) || other.path_of(&name)?.exists() {
                        continue;
                    }
                    other.put(&self.get(&name)?)?;
                    copied += 1;
                }
            }
        }
        Ok(copied)
    }

    /// Removes temp files of interrupted writes and uploads; returns how many. Runs in the
    /// background after the start (D-63), so it leaves the temp files of this process alone.
    pub fn remove_stale_temp_files(&self) -> Result<usize, CoreError> {
        // Uploads in pieces write next to the hash folders.
        let mut removed = atomic::remove_stale_temp_files(&self.root)?;
        for first in subfolders(&self.root)? {
            for second in subfolders(&first)? {
                removed += atomic::remove_stale_temp_files(&second)?;
            }
        }
        Ok(removed)
    }
}

/// A file arriving in pieces (M6-4, D-68): written to a temp file in the store's folder and hashed
/// on the way, so even files of several gigabytes never sit in memory as a whole. [`finish`]
/// moves it under its hash like [`AttachmentStore::put`]; dropped unfinished, the temp file goes.
///
/// [`finish`]: Upload::finish
pub struct Upload {
    store: AttachmentStore,
    temp: PathBuf,
    file: Option<File>,
    hasher: Sha256,
    size: u64,
}

impl Upload {
    pub fn append(&mut self, bytes: &[u8]) -> Result<(), CoreError> {
        let file = self.file.as_mut().ok_or(CoreError::WriterStopped)?;
        file.write_all(bytes)?;
        self.hasher.update(bytes);
        self.size += bytes.len() as u64;
        Ok(())
    }

    /// Bytes received so far.
    pub fn size(&self) -> u64 {
        self.size
    }

    /// Makes the file durable and moves it to its place; identical content is kept only once.
    pub fn finish(mut self) -> Result<AttachmentInfo, CoreError> {
        let file = self.file.take().ok_or(CoreError::WriterStopped)?;
        file.sync_all()?;
        drop(file);
        let hash: String = self
            .hasher
            .clone()
            .finalize()
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        let target = self.store.path_of(&hash)?;
        if target.exists() && self.store.verify(&hash)? {
            fs::remove_file(&self.temp)?;
        } else {
            let folder = target
                .parent()
                .ok_or_else(|| CoreError::InvalidAttachmentId(hash.clone()))?;
            fs::create_dir_all(folder)?;
            fs::rename(&self.temp, &target)?;
            atomic::sync_directory(folder)?;
        }
        Ok(AttachmentInfo {
            hash,
            size: self.size,
        })
    }
}

impl Drop for Upload {
    fn drop(&mut self) {
        if self.file.take().is_some() {
            // Not finished: the piece written so far is of no use.
            let _ = fs::remove_file(&self.temp);
        }
    }
}

/// Registers a stored attachment in the database (idempotent). Writer thread only.
pub fn record(
    conn: &Connection,
    info: &AttachmentInfo,
    mime: &str,
    original_name: Option<&str>,
) -> Result<(), CoreError> {
    let size = i64::try_from(info.size).unwrap_or(i64::MAX);
    conn.execute(
        "INSERT OR IGNORE INTO attachment (hash, size, mime, original_name, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![info.hash, size, mime, original_name, now_ms()],
    )?;
    // Inserted again: in use, whatever an earlier scan noted (D-67).
    conn.execute(
        "DELETE FROM attachment_unused WHERE hash = ?1",
        [&info.hash],
    )?;
    Ok(())
}

/// What the attachment table knows about a stored file (MED-02: shown with the file block).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentDetails {
    pub size: i64,
    pub mime: String,
    /// The file name at insertion, if the app knew it.
    pub name: Option<String>,
}

pub fn details_of(conn: &Connection, hash: &str) -> Result<Option<AttachmentDetails>, CoreError> {
    Ok(conn
        .query_row(
            "SELECT size, mime, original_name FROM attachment WHERE hash = ?1",
            [hash],
            |row| {
                Ok(AttachmentDetails {
                    size: row.get(0)?,
                    mime: row.get(1)?,
                    name: row.get(2)?,
                })
            },
        )
        .optional()?)
}

/// The recorded media type of an attachment, if it has a row.
pub fn mime_of(conn: &Connection, hash: &str) -> Result<Option<String>, CoreError> {
    Ok(conn
        .query_row(
            "SELECT mime FROM attachment WHERE hash = ?1",
            [hash],
            |row| row.get(0),
        )
        .optional()?)
}

fn subfolders(directory: &Path) -> Result<Vec<PathBuf>, CoreError> {
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.into()),
    };
    let mut folders = Vec::new();
    for entry in entries {
        let entry = entry?;
        if entry.file_type()?.is_dir() {
            folders.push(entry.path());
        }
    }
    Ok(folders)
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

pub(crate) fn is_valid_hash(hash: &str) -> bool {
    hash.len() == 64
        && hash
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hash_of_known_value() {
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn rejects_hashes_that_could_escape_the_folder() {
        let store = AttachmentStore::new("/tmp/attachments");
        for bad in [
            "../../etc/passwd",
            "",
            "ABC",
            &"g".repeat(64),
            &"a".repeat(63),
        ] {
            assert!(matches!(
                store.path_of(bad),
                Err(CoreError::InvalidAttachmentId(_))
            ));
        }
    }
}
