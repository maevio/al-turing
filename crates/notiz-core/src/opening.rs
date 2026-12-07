//! Opening attachments with the system's own apps (MED-02, D-65).
//!
//! The store keeps attachments under their hash, without name or extension; the system picks an
//! app by the file name. So a copy with the original name is written to a folder of its own and
//! opened from there. The copy is read-only: attachments never change (CONCEPTS 3.x), and an app
//! must not save edits into a file the user might take for the original – it asks for a new
//! place instead. File types that run programs are never opened from here (see [`is_risky`]).

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use crate::atomic;
use crate::attachments::{AttachmentStore, sha256_hex};
use crate::error::CoreError;
use crate::export::file_name;

/// Places tried for a copy before giving up (each taken one holds a changed copy).
const MAX_PLACES: usize = 100;

/// Endings of files that start a program, script, installer or shortcut when opened. Such a file
/// in a note may come from anywhere; opening it from the app would run it with one click.
// Grouped by system, so a missing ending is easy to spot.
#[rustfmt::skip]
const RISKY_ENDINGS: &[&str] = &[
    // macOS
    "app", "command", "tool", "terminal", "workflow", "action", "scpt", "scptd", "applescript",
    "pkg", "mpkg", "prefpane", "kext", "osax", "plugin", "dylib", "webloc", "inetloc", "fileloc",
    // Windows
    "exe", "com", "bat", "cmd", "msi", "msp", "mst", "scr", "pif", "cpl", "lnk", "url", "reg",
    "hta", "msc", "gadget", "dll", "sys", "vbs", "vbe", "vb", "jse", "ws", "wsf", "wsh", "ps1",
    "psm1", "psd1", "chm", "inf", "scf", "xll", "isp", "mde", "ade", "adp",
    "appx", "msix", "appref-ms", "application", "library-ms", "settingcontent-ms",
    // Linux and everywhere
    "sh", "bash", "zsh", "csh", "ksh", "fish", "run", "bin", "desktop", "appimage", "deb", "rpm",
    "snap", "flatpakref", "so", "py", "pyw", "pyc", "pl", "rb", "php", "js", "mjs", "jar", "jnlp",
    "elf", "out",
];

/// Whether opening a file with this name would run a program (decided by the ending, as the
/// system decides). Check the name of the copy actually written: that is what the system sees.
/// Files without an ending are not risky: the system asks which app to use.
pub fn is_risky(name: &str) -> bool {
    let name = name.trim_end_matches(['.', ' ']);
    let Some((_, ending)) = name.rsplit_once('.') else {
        return false;
    };
    let ending = ending.to_ascii_lowercase();
    RISKY_ENDINGS.contains(&ending.as_str())
}

/// Writes (or finds) the read-only copy of an attachment under `name` inside `folder` and returns
/// its path. The name is cleaned for every file system and never leaves the folder. An existing
/// copy is used again only if it still has exactly the attachment's content; a changed one is left
/// alone and a new copy is written next to it.
pub fn prepare_copy(
    store: &AttachmentStore,
    hash: &str,
    name: &str,
    folder: &Path,
) -> Result<PathBuf, CoreError> {
    // Checks the hash and the stored bytes against it.
    let bytes = store.get(hash)?;
    place_copy(&bytes, hash, name, folder)
}

/// Like [`prepare_copy`] for a file that is not in the attachment store, e.g. a mail's
/// attachment: the copy is named after the hash of `bytes`, so [`tidy`] treats it alike.
pub fn prepare_copy_of_bytes(
    bytes: &[u8],
    name: &str,
    folder: &Path,
) -> Result<PathBuf, CoreError> {
    place_copy(bytes, &sha256_hex(bytes), name, folder)
}

fn place_copy(bytes: &[u8], hash: &str, name: &str, folder: &Path) -> Result<PathBuf, CoreError> {
    let fallback = hash.get(..12).unwrap_or(hash);
    let name = file_name(name, fallback);
    let prefix = hash.get(..16).unwrap_or(hash);
    for attempt in 1..=MAX_PLACES {
        let place = if attempt == 1 {
            folder.join(prefix)
        } else {
            folder.join(format!("{prefix}-{attempt}"))
        };
        let target = place.join(&name);
        match fs::read(&target) {
            Ok(existing) if sha256_hex(&existing) == hash => return Ok(target),
            // Changed by someone: keep it, try the next place.
            Ok(_) => continue,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                atomic::write(&target, bytes)?;
                let mut permissions = fs::metadata(&target)?.permissions();
                permissions.set_readonly(true);
                fs::set_permissions(&target, permissions)?;
                return Ok(target);
            }
            Err(error) => return Err(error.into()),
        }
    }
    Err(CoreError::Io(std::io::Error::other(format!(
        "{MAX_PLACES} changed copies of this attachment are in the way"
    ))))
}

/// How long opened copies stay: long enough to open a file again, short enough not to pile up.
pub const COPIES_KEPT_FOR: Duration = Duration::from_secs(7 * 24 * 60 * 60);

/// Removes copies older than `kept_for` that still have exactly their attachment's content (the
/// folder name starts with the hash). A changed copy may hold someone's work: it stays. Returns
/// how many were removed.
pub fn tidy(folder: &Path, kept_for: Duration) -> Result<usize, CoreError> {
    let Some(cutoff) = SystemTime::now().checked_sub(kept_for) else {
        return Ok(0);
    };
    let places = match fs::read_dir(folder) {
        Ok(places) => places,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(0),
        Err(error) => return Err(error.into()),
    };
    let mut removed = 0;
    for place in places {
        let place = place?.path();
        let Some(prefix) = place
            .file_name()
            .and_then(|name| name.to_str())
            .and_then(|name| name.split('-').next())
            .map(str::to_owned)
        else {
            continue;
        };
        if !place.is_dir() {
            continue;
        }
        for copy in fs::read_dir(&place)? {
            let copy = copy?.path();
            let metadata = fs::metadata(&copy)?;
            let old = metadata.modified().is_ok_and(|modified| modified < cutoff);
            if !old || !metadata.is_file() {
                continue;
            }
            let unchanged =
                fs::read(&copy).is_ok_and(|bytes| sha256_hex(&bytes).starts_with(&prefix));
            if unchanged {
                let mut permissions = metadata.permissions();
                #[allow(clippy::permissions_set_readonly_false)]
                permissions.set_readonly(false);
                fs::set_permissions(&copy, permissions)?;
                fs::remove_file(&copy)?;
                removed += 1;
            }
        }
        // Only empty folders go; fails harmlessly otherwise.
        let _ = fs::remove_dir(&place);
    }
    Ok(removed)
}
