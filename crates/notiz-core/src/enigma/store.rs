//! Where the vault lies on the disk (docs/ENIGMA.md §4, §5): one file, always written atomically,
//! with the last few states before it kept next to it and copies in the workspace's backups.
//! Nothing here can read a vault – these are files of encrypted bytes.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use super::format;
use crate::atomic;
use crate::error::CoreError;

pub const VAULT_FILE: &str = "vault.enigma";
const STATE_PREFIX: &str = "vault-";
const STATE_SUFFIX: &str = ".enigma";
/// Earlier states kept next to the vault.
const KEPT_STATES: usize = 5;
/// Copies kept in the backups of the workspace.
const KEPT_BACKUPS: usize = 20;
/// Largest vault file that is read (256 MiB).
pub const MAX_FILE_BYTES: u64 = 256 * 1024 * 1024;

/// SHA-256 of a vault file: tells whether the file on the disk is still the one the app read.
pub type FileHash = [u8; 32];

pub fn hash(bytes: &[u8]) -> FileHash {
    Sha256::digest(bytes).into()
}

/// The `enigma` folder of a workspace.
#[derive(Debug, Clone)]
pub struct VaultStore {
    dir: PathBuf,
}

/// When a kept state was written and its write counter, from its file name; `None` for any other
/// file. Names look like `vault-<ms since 1970>-<counter>-<8 hex digits of its hash>.enigma`: a new
/// vault starts counting at 1 again, so the counter alone could name a copy of an earlier vault.
fn state_order(name: &str) -> Option<(i64, u64)> {
    let middle = name
        .strip_prefix(STATE_PREFIX)?
        .strip_suffix(STATE_SUFFIX)?;
    let mut parts = middle.split('-');
    let (written, generation, hash) = (parts.next()?, parts.next()?, parts.next()?);
    let digits = |text: &str| !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit());
    let hex = hash.len() == 8 && hash.bytes().all(|b| b.is_ascii_hexdigit());
    if parts.next().is_some() || !digits(written) || !digits(generation) || !hex {
        return None;
    }
    Some((written.parse().ok()?, generation.parse().ok()?))
}

/// The name a vault file is kept under.
fn state_name(bytes: &[u8]) -> Result<String, CoreError> {
    let header = format::parse(bytes)?.header;
    let hash = format::to_hex(&hash(bytes)[..4]);
    Ok(format!(
        "{STATE_PREFIX}{:013}-{:010}-{hash}{STATE_SUFFIX}",
        header.written_at.max(0),
        header.generation
    ))
}

/// The kept states in `dir`, oldest first. Other files are never touched.
/// A kept state: when it was written and its counter, and where it lies.
type KeptState = ((i64, u64), PathBuf);

fn states_in(dir: &Path) -> Result<Vec<KeptState>, CoreError> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.into()),
    };
    let mut states = Vec::new();
    for entry in entries {
        let entry = entry?;
        if let Some(order) = state_order(&entry.file_name().to_string_lossy()) {
            states.push((order, entry.path()));
        }
    }
    states.sort();
    Ok(states)
}

/// Removes the oldest states until `keep` are left.
fn rotate(dir: &Path, keep: usize) -> Result<(), CoreError> {
    let states = states_in(dir)?;
    for (_, path) in states.iter().take(states.len().saturating_sub(keep)) {
        fs::remove_file(path)?;
    }
    Ok(())
}

/// Puts `bytes` (a vault file) into `dir` under the name of its state. False if it is there already.
fn keep_state(dir: &Path, bytes: &[u8]) -> Result<bool, CoreError> {
    let target = dir.join(state_name(bytes)?);
    if fs::read(&target).is_ok_and(|kept| kept == bytes) {
        return Ok(false);
    }
    atomic::write(&target, bytes)?;
    Ok(true)
}

impl VaultStore {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        VaultStore { dir: dir.into() }
    }

    pub fn path(&self) -> PathBuf {
        self.dir.join(VAULT_FILE)
    }

    /// Whether a vault file is there – readable or not.
    pub fn exists(&self) -> bool {
        self.path().exists()
    }

    /// The vault file as it is, or `None` if there is none.
    pub fn read(&self) -> Result<Option<Vec<u8>>, CoreError> {
        // A real vault stays far below this; a huge file is not read into memory to find out.
        if fs::metadata(self.path()).is_ok_and(|meta| meta.len() > MAX_FILE_BYTES) {
            return Err(CoreError::VaultDamaged("the file is too large".into()));
        }
        match fs::read(self.path()) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error.into()),
        }
    }

    /// Replaces the vault with `bytes`, but only if the file on the disk is still the one the
    /// app knows (`expected`; `None` means: there must be no vault yet). The state before is kept
    /// next to it. Returns the hash of what was written.
    pub fn write(&self, bytes: &[u8], expected: Option<&FileHash>) -> Result<FileHash, CoreError> {
        let on_disk = self.read()?;
        match (&on_disk, expected) {
            (None, None) => {}
            (Some(current), Some(expected)) if hash(current) == *expected => {}
            (Some(_), None) => return Err(CoreError::Vault("a vault exists already".into())),
            _ => return Err(CoreError::VaultChangedOutside),
        }
        if let Some(current) = &on_disk {
            keep_state(&self.dir, current)?;
        }
        atomic::write(&self.path(), bytes)?;
        // The new vault is safely on the disk; a state too many is cleared away next time.
        let _ = rotate(&self.dir, KEPT_STATES);
        Ok(hash(bytes))
    }

    /// The earlier states next to the vault, oldest first.
    pub fn states(&self) -> Result<Vec<PathBuf>, CoreError> {
        Ok(states_in(&self.dir)?
            .into_iter()
            .map(|(_, path)| path)
            .collect())
    }

    /// Removes the earlier states next to the vault (after the master password changed: they
    /// still open with the old one). Returns how many.
    pub fn remove_states(&self) -> Result<usize, CoreError> {
        let states = self.states()?;
        for path in &states {
            fs::remove_file(path)?;
        }
        Ok(states.len())
    }

    /// Copies the vault into `backups` (the `enigma` folder of a backup place) unless this state
    /// is there already. Returns whether it copied.
    pub fn copy_to_backups(&self, backups: &Path) -> Result<bool, CoreError> {
        let Some(bytes) = self.read()? else {
            return Ok(false);
        };
        let copied = keep_state(backups, &bytes)?;
        rotate(backups, KEPT_BACKUPS)?;
        Ok(copied)
    }

    /// The copies in a backup place, oldest first.
    pub fn backups_in(backups: &Path) -> Result<Vec<PathBuf>, CoreError> {
        Ok(states_in(backups)?
            .into_iter()
            .map(|(_, path)| path)
            .collect())
    }

    /// Removes the copies in a backup place except the one of the current vault (the interface
    /// asks before; used after the master password changed). Returns how many.
    pub fn remove_old_backups(&self, backups: &Path) -> Result<usize, CoreError> {
        let current = match self.read()? {
            Some(bytes) => Some(state_name(&bytes)?),
            None => None,
        };
        let mut removed = 0;
        for (_, path) in states_in(backups)? {
            let name = path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned());
            if name != current {
                fs::remove_file(path)?;
                removed += 1;
            }
        }
        Ok(removed)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;
    use crate::enigma::crypto::{KdfParams, NONCE_LEN, SALT_LEN};
    use crate::enigma::format::{DataHeader, FORMAT_VERSION, Header, KdfHeader, KeyHeader};

    /// A file that parses as a vault of the given state (its content is not decryptable).
    fn file(generation: u64) -> Vec<u8> {
        file_of(generation, b"inhalt")
    }

    /// The same, with other content: like a different vault that reached the same counter.
    fn file_of(generation: u64, content: &[u8]) -> Vec<u8> {
        let header = Header {
            version: FORMAT_VERSION,
            kdf: KdfHeader::new(KdfParams::MINIMUM, &[1; SALT_LEN]),
            key: KeyHeader::new(&[2; NONCE_LEN], &[3; 48]),
            data: DataHeader::new(&[4; NONCE_LEN]),
            generation,
            written_at: i64::try_from(generation).unwrap() * 1000,
        };
        [format::prefix(&header).unwrap().as_slice(), content].concat()
    }

    fn names(paths: &[PathBuf]) -> Vec<String> {
        paths
            .iter()
            .map(|path| path.file_name().unwrap().to_string_lossy().into_owned())
            .collect()
    }

    #[test]
    fn writing_keeps_the_state_before_and_only_a_few_of_them() {
        let dir = tempfile::tempdir().unwrap();
        let store = VaultStore::new(dir.path().join("enigma"));
        assert!(!store.exists());
        let mut known = store.write(&file(1), None).unwrap();
        assert_eq!(store.read().unwrap().unwrap(), file(1));
        assert!(store.states().unwrap().is_empty());

        for generation in 2..=9 {
            known = store.write(&file(generation), Some(&known)).unwrap();
        }
        assert_eq!(store.read().unwrap().unwrap(), file(9));
        assert_eq!(
            names(&store.states().unwrap()),
            (4..=8)
                .map(|generation| state_name(&file(generation)).unwrap())
                .collect::<Vec<_>>()
        );
        // The newest kept state is exactly the file before the last write.
        assert_eq!(
            fs::read(store.states().unwrap().last().unwrap()).unwrap(),
            file(8)
        );
    }

    #[test]
    fn a_file_changed_or_made_by_someone_else_is_never_written_over() {
        let dir = tempfile::tempdir().unwrap();
        let store = VaultStore::new(dir.path());
        let known = store.write(&file(1), None).unwrap();
        // Creating again: refused, the vault stays.
        assert!(matches!(
            store.write(&file(2), None),
            Err(CoreError::Vault(_))
        ));

        // Another program replaces the file.
        fs::write(store.path(), file(7)).unwrap();
        assert!(matches!(
            store.write(&file(2), Some(&known)),
            Err(CoreError::VaultChangedOutside)
        ));
        assert_eq!(store.read().unwrap().unwrap(), file(7));

        // Or removes it.
        fs::remove_file(store.path()).unwrap();
        assert!(matches!(
            store.write(&file(2), Some(&known)),
            Err(CoreError::VaultChangedOutside)
        ));
        assert!(!store.exists());
    }

    #[test]
    fn backups_take_each_state_once_and_other_files_are_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        let store = VaultStore::new(dir.path().join("enigma"));
        let backups = dir.path().join("backups/enigma");
        assert!(!store.copy_to_backups(&backups).unwrap());

        let mut known = store.write(&file(1), None).unwrap();
        assert!(store.copy_to_backups(&backups).unwrap());
        assert!(!store.copy_to_backups(&backups).unwrap());
        fs::write(backups.join("notiz.txt"), b"bleibt").unwrap();
        fs::write(backups.join("vault-alt.enigma"), b"bleibt").unwrap();
        for generation in 2..=30 {
            known = store.write(&file(generation), Some(&known)).unwrap();
            assert!(store.copy_to_backups(&backups).unwrap());
        }
        let kept = VaultStore::backups_in(&backups).unwrap();
        assert_eq!(kept.len(), KEPT_BACKUPS);
        assert_eq!(
            names(&kept).last().unwrap(),
            &state_name(&file(30)).unwrap()
        );

        // After a password change: everything but the current state goes, on request.
        assert_eq!(
            store.remove_old_backups(&backups).unwrap(),
            KEPT_BACKUPS - 1
        );
        assert_eq!(
            names(&VaultStore::backups_in(&backups).unwrap()),
            [state_name(&file(30)).unwrap()]
        );
        assert_eq!(store.remove_states().unwrap(), KEPT_STATES);
        assert_eq!(fs::read(backups.join("notiz.txt")).unwrap(), b"bleibt");
        assert_eq!(
            fs::read(backups.join("vault-alt.enigma")).unwrap(),
            b"bleibt"
        );
    }

    #[test]
    fn copies_of_an_earlier_vault_are_never_overwritten_by_a_new_one() {
        let dir = tempfile::tempdir().unwrap();
        let backups = dir.path().join("backups/enigma");
        let first = VaultStore::new(dir.path().join("eins"));
        first.write(&file(1), None).unwrap();
        assert!(first.copy_to_backups(&backups).unwrap());

        // A new vault after the old one was put aside: it counts from 1 again.
        let second = VaultStore::new(dir.path().join("zwei"));
        second.write(&file_of(1, b"anderer tresor"), None).unwrap();
        assert!(second.copy_to_backups(&backups).unwrap());
        let kept: Vec<Vec<u8>> = VaultStore::backups_in(&backups)
            .unwrap()
            .iter()
            .map(|path| fs::read(path).unwrap())
            .collect();
        assert_eq!(kept.len(), 2);
        assert!(kept.contains(&file(1)) && kept.contains(&file_of(1, b"anderer tresor")));
    }

    #[test]
    fn only_names_of_kept_states_count() {
        assert_eq!(
            state_order("vault-0001731600000000-0000000003-0a1b2c3d.enigma"),
            Some((1_731_600_000_000, 3))
        );
        for other in [
            "vault.enigma",
            "vault-alt.enigma",
            "vault-12-3.enigma",
            "vault-12-3-xyz12345.enigma",
            "vault-12-3-0a1b2c3d-4.enigma",
            ".notiz-tmp-1-0",
        ] {
            assert_eq!(state_order(other), None, "{other}");
        }
    }
}
