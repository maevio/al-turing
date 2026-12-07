//! Writing files so that a crash leaves either the old or the new content, never a mixture
//! (ARCHITECTURE §5). Never overwrite user files in place; always use [`write`].

use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use crate::error::CoreError;

/// Prefix of temporary files; [`remove_temp_files`] only ever deletes files with this prefix.
const TEMP_PREFIX: &str = ".notiz-tmp-";

static COUNTER: AtomicU64 = AtomicU64::new(0);

/// Atomically replaces (or creates) `path` with `contents`:
/// temp file in the same folder → flush to disk → rename over the target → flush the folder.
/// On macOS `sync_all` uses F_FULLFSYNC, the real flush to the SSD.
pub fn write(path: &Path, contents: &[u8]) -> Result<(), CoreError> {
    write_with(path, |file| Ok(file.write_all(contents)?))
}

/// Like [`write`], for content produced piece by piece (e.g. an archive larger than memory):
/// `fill` writes into the temp file; only if it succeeds does the file replace `path`.
pub fn write_with(
    path: &Path,
    fill: impl FnOnce(&mut File) -> Result<(), CoreError>,
) -> Result<(), CoreError> {
    let directory = parent_of(path)?;
    fs::create_dir_all(&directory)?;
    let temp = temp_path(&directory);
    let result = (|| -> Result<(), CoreError> {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)?;
        fill(&mut file)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, path)?;
        sync_directory(&directory)
    })();
    if result.is_err() {
        // Best effort: the temp file is useless now; a leftover is cleaned up on the next start.
        let _ = fs::remove_file(&temp);
    }
    result
}

/// A new, unused temp file name in `directory`; leftovers of other processes are removed by
/// [`remove_stale_temp_files`].
pub(crate) fn temp_path(directory: &Path) -> PathBuf {
    directory.join(format!(
        "{TEMP_PREFIX}{}-{}",
        std::process::id(),
        COUNTER.fetch_add(1, Ordering::Relaxed)
    ))
}

/// Deletes leftover temp files of interrupted writes in `directory` (not recursive).
/// Returns how many were removed. Only touches files with our own prefix.
pub fn remove_temp_files(directory: &Path) -> Result<usize, CoreError> {
    remove_matching(directory, TEMP_PREFIX, None)
}

/// Like [`remove_temp_files`], but leaves the temp files of this process alone: they may belong to
/// a write still in progress (for a cleanup that runs while the app already works).
pub fn remove_stale_temp_files(directory: &Path) -> Result<usize, CoreError> {
    let own = format!("{TEMP_PREFIX}{}-", std::process::id());
    remove_matching(directory, TEMP_PREFIX, Some(&own))
}

fn remove_matching(
    directory: &Path,
    prefix: &str,
    except: Option<&str>,
) -> Result<usize, CoreError> {
    let mut removed = 0;
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(0),
        Err(error) => return Err(error.into()),
    };
    for entry in entries {
        let entry = entry?;
        let is_temp = entry.file_name().to_str().is_some_and(|name| {
            name.starts_with(prefix) && !except.is_some_and(|own| name.starts_with(own))
        });
        if is_temp && entry.file_type()?.is_file() {
            fs::remove_file(entry.path())?;
            removed += 1;
        }
    }
    Ok(removed)
}

fn parent_of(path: &Path) -> Result<PathBuf, CoreError> {
    match path.parent() {
        Some(parent) if !parent.as_os_str().is_empty() => Ok(parent.to_path_buf()),
        _ => Ok(PathBuf::from(".")),
    }
}

/// Flushes a file that was written by someone else (e.g. SQLite) to the disk. Opened for writing,
/// because Windows refuses to flush a file opened only for reading ("Access is denied"); the content
/// stays untouched (no truncation).
pub(crate) fn sync_file(path: &Path) -> Result<(), CoreError> {
    OpenOptions::new().write(true).open(path)?.sync_all()?;
    Ok(())
}

/// Makes the rename itself durable. Windows has no directory handles for this; NTFS journals
/// the rename on its own there.
#[cfg(unix)]
pub(crate) fn sync_directory(directory: &Path) -> Result<(), CoreError> {
    File::open(directory)?.sync_all()?;
    Ok(())
}

#[cfg(not(unix))]
pub(crate) fn sync_directory(_directory: &Path) -> Result<(), CoreError> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_and_replaces_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sub").join("settings.json");
        write(&path, b"first").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"first");
        write(&path, b"second").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"second");
        assert_eq!(remove_temp_files(&path.with_file_name("")).unwrap(), 0);
    }

    #[test]
    fn removes_only_own_temp_files() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(format!("{TEMP_PREFIX}123-0")), b"x").unwrap();
        fs::write(dir.path().join("note.md"), b"keep").unwrap();
        assert_eq!(remove_temp_files(dir.path()).unwrap(), 1);
        assert!(dir.path().join("note.md").exists());
    }
}
