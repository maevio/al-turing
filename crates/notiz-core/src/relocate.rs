//! Moving a workspace to another folder (SET-01). The workspace is copied while it is closed,
//! file by file, each written atomically and then compared with the original. The old folder is
//! never deleted by the app: the user removes it once everything is fine (docs/DEVELOPMENT.md, data safety).

use std::fs::{self, File};
use std::io::{self, Read};
use std::path::Path;

use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::atomic;
use crate::error::CoreError;
use crate::workspace::LOCK_FILE;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyReport {
    pub files: usize,
    pub bytes: u64,
}

fn refuse(message: &str) -> CoreError {
    CoreError::Relocate(message.to_owned())
}

/// Copies the closed workspace in `source` to `target`, which must be new or empty and outside
/// the workspace. Leaves out the lock file and temp files of interrupted writes.
pub fn copy_closed_workspace(source: &Path, target: &Path) -> Result<CopyReport, CoreError> {
    if target.starts_with(source) {
        return Err(refuse("the new folder lies inside the workspace"));
    }
    if target.exists() && fs::read_dir(target)?.next().is_some() {
        return Err(refuse("the new folder is not empty"));
    }
    fs::create_dir_all(target)?;
    let mut report = CopyReport { files: 0, bytes: 0 };
    copy_folder(source, target, &mut report)?;
    Ok(report)
}

fn copy_folder(from: &Path, to: &Path, report: &mut CopyReport) -> Result<(), CoreError> {
    let mut entries: Vec<_> = fs::read_dir(from)?.collect::<Result<_, _>>()?;
    entries.sort_by_key(fs::DirEntry::file_name);
    for entry in entries {
        let name = entry.file_name();
        let text = name.to_string_lossy();
        if text == LOCK_FILE || text.starts_with(".notiz-tmp-") {
            continue;
        }
        let kind = entry.file_type()?;
        let (source, target) = (entry.path(), to.join(&name));
        if kind.is_dir() {
            fs::create_dir_all(&target)?;
            copy_folder(&source, &target, report)?;
        } else if kind.is_file() {
            atomic::write_with(&target, |file| {
                io::copy(&mut File::open(&source)?, file)?;
                Ok(())
            })?;
            if sha256_of(&source)? != sha256_of(&target)? {
                return Err(refuse(&format!(
                    "{} differs after copying",
                    target.display()
                )));
            }
            report.files += 1;
            report.bytes += fs::metadata(&target)?.len();
        } else {
            // Workspaces contain only files and folders; anything else is not copied blindly.
            return Err(refuse(&format!("unexpected entry {}", source.display())));
        }
    }
    Ok(())
}

fn sha256_of(path: &Path) -> Result<[u8; 32], CoreError> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1 << 16];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hasher.finalize().into())
}
