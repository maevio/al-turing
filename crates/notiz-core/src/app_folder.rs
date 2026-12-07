//! A new app id means new app folders (M22-2, D-103): the operating system names them after the id,
//! so after a rename the app would start empty. On the first start under the new id, the folders of
//! the old id are copied over once. They are copied, never moved: the old folders stay exactly as
//! they were until the user removes them (data safety, docs/DEVELOPMENT.md).

use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use crate::atomic;
use crate::error::CoreError;

/// Partial copies of an interrupted start; only folders with this prefix are ever removed.
const TEMP_PREFIX: &str = ".notiz-tmp-adopt-";
/// Lies in the new folder while a copy is under way: a start that stops in the middle finishes the
/// copy next time, although the new folder already holds some of the data.
const PENDING: &str = ".notiz-adopt-pending";

/// What one adoption copied.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Adopted {
    pub from: PathBuf,
    /// Files copied, in all folders.
    pub files: usize,
}

/// Whether a folder holds data of this app (settings, workspaces or the journal).
fn holds_data(dir: &Path) -> bool {
    dir.join("settings.json").is_file()
        || dir.join("workspaces").is_dir()
        || dir.join("journal").is_dir()
}

/// Copies the old app folder `old` into `new`, if `old` holds data and `new` holds none yet (or a
/// copy into it was interrupted). Entries already in `new` (e.g. a webview folder made before, or
/// an entry an interrupted start finished) are left alone. Each entry lands under a temporary name
/// first and is renamed when complete, so a crash never leaves half a copy in place; the next start
/// removes such leftovers and copies the rest.
pub fn adopt_old_folder(old: &Path, new: &Path) -> Result<Option<Adopted>, CoreError> {
    let pending = new.join(PENDING);
    if old == new || !holds_data(old) || (holds_data(new) && !pending.exists()) {
        return Ok(None);
    }
    fs::create_dir_all(new)?;
    if !pending.exists() {
        atomic::write(&pending, b"")?;
    }
    remove_partial_copies(new)?;
    let mut files = 0;
    for entry in fs::read_dir(old)? {
        let entry = entry?;
        let target = new.join(entry.file_name());
        if entry.file_name() == PENDING || target.exists() {
            continue;
        }
        let temp = new.join(format!(
            "{TEMP_PREFIX}{}",
            entry.file_name().to_string_lossy()
        ));
        let before = fingerprint(&entry.path())?;
        files += copy_tree(&entry.path(), &temp)?;
        if fingerprint(&entry.path())? != before {
            // Something wrote there meanwhile, most likely the old app, still open: its database
            // copied at two moments would not fit together. Nothing is taken over; try again later.
            remove_tree(&temp)?;
            return Err(std::io::Error::other(format!(
                "{} changed while it was copied; is the app with the old name still open? Close it and start again",
                entry.path().display()
            ))
            .into());
        }
        fs::rename(&temp, &target)?;
    }
    atomic::sync_directory(new)?;
    fs::remove_file(&pending)?;
    atomic::sync_directory(new)?;
    Ok(Some(Adopted {
        from: old.to_path_buf(),
        files,
    }))
}

/// Removes partial copies of an interrupted start (only folders and files with our prefix).
fn remove_partial_copies(dir: &Path) -> Result<(), CoreError> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        if entry.file_name().to_string_lossy().starts_with(TEMP_PREFIX) {
            remove_tree(&entry.path())?;
        }
    }
    Ok(())
}

/// Removes one of our partial copies, a folder or a file.
fn remove_tree(path: &Path) -> Result<(), CoreError> {
    if fs::symlink_metadata(path)?.is_dir() {
        fs::remove_dir_all(path)?;
    } else {
        fs::remove_file(path)?;
    }
    Ok(())
}

/// Every file below `path` with its size and time of change, to notice writes during a copy.
fn fingerprint(path: &Path) -> Result<Vec<(PathBuf, u64, Option<SystemTime>)>, CoreError> {
    let mut found = Vec::new();
    let mut stack = vec![path.to_path_buf()];
    while let Some(current) = stack.pop() {
        let meta = fs::symlink_metadata(&current)?;
        if meta.is_dir() {
            for entry in fs::read_dir(&current)? {
                stack.push(entry?.path());
            }
        } else if meta.is_file() {
            found.push((current, meta.len(), meta.modified().ok()));
        }
    }
    found.sort();
    Ok(found)
}

/// Copies a file or a folder with everything in it; every file is flushed to the disk. Links are
/// not followed (the app makes none). Returns the number of files.
fn copy_tree(from: &Path, to: &Path) -> Result<usize, CoreError> {
    let kind = fs::symlink_metadata(from)?.file_type();
    if kind.is_file() {
        fs::copy(from, to)?;
        atomic::sync_file(to)?;
        return Ok(1);
    }
    if !kind.is_dir() {
        return Ok(0);
    }
    fs::create_dir_all(to)?;
    let mut files = 0;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        files += copy_tree(&entry.path(), &to.join(entry.file_name()))?;
    }
    atomic::sync_directory(to)?;
    Ok(files)
}

/// `path` moved from below `from` to below `to`, or `None` if it was not below `from`.
pub fn rebased(path: &Path, from: &Path, to: &Path) -> Option<PathBuf> {
    path.strip_prefix(from).ok().map(|rest| to.join(rest))
}
