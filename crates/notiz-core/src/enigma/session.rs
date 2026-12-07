//! An unlocked vault (docs/ENIGMA.md §5, §6): the data key and the decrypted entries in memory.
//! Every change is encrypted and written to the disk before it counts; if writing fails, the
//! session keeps the state before. Dropping the session overwrites key and entries.

use std::path::Path;

use unicode_normalization::UnicodeNormalization;
use zeroize::Zeroizing;

use super::crypto::{self, KdfParams, NONCE_LEN, SALT_LEN, SecretKey};
use super::format::{self, DataHeader, FORMAT_VERSION, Header, KdfHeader, KeyHeader};
use super::model::{
    Entry, EntryDetail, EntryDraft, EntrySummary, MailKey, MergeCount, Payload, VaultSettings,
};
use super::store::{self, FileHash, VaultStore};
use super::{strength, totp, transfer};
use crate::atomic;
use crate::error::CoreError;
use crate::mail::account::{AccountDraft, AccountView, MAX_ACCOUNTS, MailAccount};

/// Shortest master password taken for a new vault.
pub const MIN_MASTER_PASSWORD: usize = 10;

/// After the master password changed: earlier states next to the vault that could not be
/// removed (they still open with the old password). Normally none.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PasswordChange {
    pub old_states_left: usize,
}

/// What turns the master password into the data key: stays the same until the password changes.
#[derive(Clone)]
struct Envelope {
    kdf: KdfHeader,
    key: KeyHeader,
}

pub struct Session {
    store: VaultStore,
    key: SecretKey,
    envelope: Envelope,
    payload: Payload,
    generation: u64,
    /// The vault file as this session read or wrote it last.
    file_hash: FileHash,
}

struct Opened {
    key: SecretKey,
    envelope: Envelope,
    payload: Payload,
    generation: u64,
}

fn refuse(message: &str) -> CoreError {
    CoreError::Vault(message.to_owned())
}

/// A master password must be long enough and not easy to guess: everything hangs on it.
pub fn check_new_password(password: &str) -> Result<(), CoreError> {
    let normalized: Zeroizing<String> = Zeroizing::new(password.nfc().collect());
    if normalized.chars().count() < MIN_MASTER_PASSWORD {
        return Err(refuse("the master password is too short"));
    }
    if strength::score(&normalized) < 2 {
        return Err(refuse("the master password is too easy to guess"));
    }
    Ok(())
}

/// A fresh data key, wrapped with the key derived from `password`.
fn new_envelope(password: &str, params: KdfParams) -> Result<(SecretKey, Envelope), CoreError> {
    let salt = crypto::random_bytes::<SALT_LEN>()?;
    let password_key = crypto::derive_key(password, &salt, params)?;
    let key = SecretKey::random()?;
    let nonce = crypto::random_bytes::<NONCE_LEN>()?;
    let wrapped = password_key.seal(&nonce, key.bytes(), &format::key_aad())?;
    let envelope = Envelope {
        kdf: KdfHeader::new(params, &salt),
        key: KeyHeader::new(&nonce, &wrapped),
    };
    Ok((key, envelope))
}

/// Unwraps the data key of a vault file with `password`.
fn unwrap_key(header: &Header, password: &str) -> Result<SecretKey, CoreError> {
    let password_key = crypto::derive_key(password, &header.kdf.salt()?, header.kdf.params()?)?;
    let data_key = password_key
        .open(
            &header.key.nonce()?,
            &header.key.wrapped()?,
            &format::key_aad(),
        )
        .ok_or(CoreError::VaultWrongPassword)?;
    SecretKey::from_slice(&data_key)
        .ok_or_else(|| CoreError::VaultDamaged("unreadable data key".into()))
}

/// Decrypts a vault file. A wrong password and a damaged file are told apart: only the right
/// password unwraps the data key, and only an unchanged file passes the check of its content.
fn open_bytes(bytes: &[u8], password: &str) -> Result<Opened, CoreError> {
    let file = format::parse(bytes)?;
    let key = unwrap_key(&file.header, password)?;
    let plaintext = key
        .open(&file.header.data.nonce()?, &file.ciphertext, &file.aad)
        .ok_or_else(|| CoreError::VaultDamaged("the content does not match its checksum".into()))?;
    Ok(Opened {
        payload: Payload::from_bytes(&plaintext)?,
        key,
        envelope: Envelope {
            kdf: file.header.kdf,
            key: file.header.key,
        },
        generation: file.header.generation,
    })
}

/// Encrypts `payload` into a complete vault file; every call takes a new random nonce.
fn seal(
    key: &SecretKey,
    envelope: &Envelope,
    payload: &Payload,
    generation: u64,
    now: i64,
) -> Result<Vec<u8>, CoreError> {
    let nonce = crypto::random_bytes::<NONCE_LEN>()?;
    let header = Header {
        version: FORMAT_VERSION,
        kdf: envelope.kdf.clone(),
        key: envelope.key.clone(),
        data: DataHeader::new(&nonce),
        generation,
        written_at: now,
    };
    let mut bytes = format::prefix(&header)?;
    let ciphertext = key.seal(&nonce, &payload.to_bytes()?, &bytes)?;
    bytes.extend_from_slice(&ciphertext);
    Ok(bytes)
}

/// The entries of another vault file, for merging them into this one.
pub fn entries_of(bytes: &[u8], password: &str) -> Result<Vec<Entry>, CoreError> {
    Ok(open_bytes(bytes, password)?.payload.entries)
}

impl Session {
    /// Makes a new, empty vault. Fails if a vault file is there already – readable or not.
    pub fn create(
        store: &VaultStore,
        password: &str,
        params: KdfParams,
        now: i64,
    ) -> Result<Session, CoreError> {
        if store.exists() {
            return Err(refuse("a vault exists already"));
        }
        check_new_password(password)?;
        let (key, envelope) = new_envelope(password, params)?;
        let payload = Payload::new();
        let bytes = seal(&key, &envelope, &payload, 1, now)?;
        let file_hash = store.write(&bytes, None)?;
        Ok(Session {
            store: store.clone(),
            key,
            envelope,
            payload,
            generation: 1,
            file_hash,
        })
    }

    /// Opens the vault with the master password.
    pub fn unlock(store: &VaultStore, password: &str) -> Result<Session, CoreError> {
        let bytes = store
            .read()?
            .ok_or_else(|| refuse("there is no vault yet"))?;
        let opened = open_bytes(&bytes, password)?;
        Ok(Session {
            store: store.clone(),
            key: opened.key,
            envelope: opened.envelope,
            payload: opened.payload,
            generation: opened.generation,
            file_hash: store::hash(&bytes),
        })
    }

    /// Writes `payload` as the next state. Only when it is on the disk does it become the
    /// session's state.
    fn save(&mut self, payload: Payload, now: i64) -> Result<(), CoreError> {
        let generation = self.generation + 1;
        let bytes = seal(&self.key, &self.envelope, &payload, generation, now)?;
        self.file_hash = self.store.write(&bytes, Some(&self.file_hash))?;
        self.payload = payload;
        self.generation = generation;
        Ok(())
    }

    /// How often this vault was written.
    pub fn generation(&self) -> u64 {
        self.generation
    }

    pub fn summaries(&self) -> Vec<EntrySummary> {
        self.payload.summaries()
    }

    pub fn detail(&self, id: &str) -> Result<EntryDetail, CoreError> {
        self.payload.detail(id)
    }

    pub fn password(&self, id: &str) -> Result<Zeroizing<String>, CoreError> {
        Ok(Zeroizing::new(
            self.payload.secret_entry(id)?.password.clone(),
        ))
    }

    /// An earlier password of the entry; 0 is the one replaced last.
    pub fn old_password(&self, id: &str, index: usize) -> Result<Zeroizing<String>, CoreError> {
        self.payload
            .secret_entry(id)?
            .history
            .get(index)
            .map(|old| Zeroizing::new(old.password.clone()))
            .ok_or_else(|| refuse("unknown earlier password"))
    }

    pub fn username(&self, id: &str) -> Result<String, CoreError> {
        Ok(self.payload.secret_entry(id)?.username.clone())
    }

    /// The entry's one-time code for the moment `unix_seconds`.
    pub fn totp(&self, id: &str, unix_seconds: u64) -> Result<totp::Code, CoreError> {
        let entry = self.payload.secret_entry(id)?;
        if entry.totp.is_empty() {
            return Err(refuse("the entry has no one-time code"));
        }
        totp::parse(&entry.totp)?.code_at(unix_seconds)
    }

    /// Adds or changes an entry and returns its id.
    pub fn save_entry(&mut self, draft: &EntryDraft, now: i64) -> Result<String, CoreError> {
        let mut payload = self.payload.clone();
        let id = payload.apply(draft, uuid::Uuid::now_v7().to_string(), now)?;
        self.save(payload, now)?;
        Ok(id)
    }

    pub fn set_trashed(
        &mut self,
        ids: &[String],
        trashed: bool,
        now: i64,
    ) -> Result<(), CoreError> {
        let mut payload = self.payload.clone();
        payload.set_trashed(ids, trashed, now)?;
        self.save(payload, now)
    }

    /// Removes entries in the trash for good. The interface asks before.
    pub fn purge(&mut self, ids: &[String], now: i64) -> Result<usize, CoreError> {
        let mut payload = self.payload.clone();
        let removed = payload.purge(ids)?;
        self.save(payload, now)?;
        Ok(removed)
    }

    pub fn settings(&self) -> VaultSettings {
        self.payload.settings
    }

    pub fn set_settings(&mut self, settings: VaultSettings, now: i64) -> Result<(), CoreError> {
        let mut payload = self.payload.clone();
        payload.settings = settings.clamped();
        self.save(payload, now)
    }

    /// The mail accounts as the interface sees them, without passwords (docs/MAIL.md §4).
    pub fn mail_accounts(&self) -> Vec<AccountView> {
        self.payload
            .mail_accounts
            .iter()
            .map(MailAccount::view)
            .collect()
    }

    /// A mail account with its password, for connecting to its servers.
    pub fn mail_account(&self, id: &str) -> Result<MailAccount, CoreError> {
        self.payload
            .mail_accounts
            .iter()
            .find(|account| account.id == id)
            .cloned()
            .ok_or_else(|| refuse("unknown mail account"))
    }

    /// The checked account `draft` describes, not yet saved: it is saved only once its servers
    /// accepted it (see [`Session::store_mail_account`]).
    pub fn mail_account_from_draft(
        &self,
        draft: &AccountDraft,
        now: i64,
    ) -> Result<MailAccount, CoreError> {
        let existing = match &draft.id {
            Some(id) => Some(
                self.payload
                    .mail_accounts
                    .iter()
                    .find(|account| &account.id == id)
                    .ok_or_else(|| refuse("unknown mail account"))?,
            ),
            None => None,
        };
        MailAccount::from_draft(draft, existing, uuid::Uuid::now_v7().to_string(), now)
    }

    /// Saves a mail account (replacing the one with the same id). The first account also makes
    /// the key of the mail store.
    pub fn store_mail_account(&mut self, account: MailAccount, now: i64) -> Result<(), CoreError> {
        account.check()?;
        let mut payload = self.payload.clone();
        let count = payload.mail_accounts.len();
        match payload
            .mail_accounts
            .iter_mut()
            .find(|known| known.id == account.id)
        {
            Some(known) => *known = account,
            None if count >= MAX_ACCOUNTS => return Err(refuse("too many mail accounts")),
            None => payload.mail_accounts.push(account),
        }
        if payload.mail_key.0.is_empty() {
            payload.mail_key = MailKey(format::to_hex(SecretKey::random()?.bytes()));
        }
        self.save(payload, now)
    }

    /// Removes a mail account from the vault. Its mails on the server stay untouched.
    pub fn remove_mail_account(&mut self, id: &str, now: i64) -> Result<(), CoreError> {
        let mut payload = self.payload.clone();
        let before = payload.mail_accounts.len();
        payload.mail_accounts.retain(|account| account.id != id);
        if payload.mail_accounts.len() == before {
            return Err(refuse("unknown mail account"));
        }
        self.save(payload, now)
    }

    /// The key of the mail store; `None` while no mail account was ever saved.
    pub fn mail_key(&self) -> Option<SecretKey> {
        let bytes = Zeroizing::new(format::from_hex(&self.payload.mail_key.0)?);
        SecretKey::from_slice(&bytes)
    }

    /// Takes in entries of another vault.
    pub fn merge(&mut self, entries: Vec<Entry>, now: i64) -> Result<MergeCount, CoreError> {
        let mut payload = self.payload.clone();
        let count = payload.merge(entries)?;
        if count.added + count.updated > 0 {
            self.save(payload, now)?;
        }
        Ok(count)
    }

    /// Takes in the rows of a browser's CSV export. Rows that are in the vault already (same
    /// title, user name, address and password) are skipped.
    pub fn import_csv(&mut self, bytes: &[u8], now: i64) -> Result<MergeCount, CoreError> {
        let mut count = MergeCount::default();
        let mut new = Vec::new();
        for entry in transfer::entries_from_csv(bytes, now)? {
            let known = self.payload.entries.iter().chain(&new).any(|own: &Entry| {
                own.deleted_at.is_none()
                    && own.title == entry.title
                    && own.username == entry.username
                    && own.url == entry.url
                    && own.password == entry.password
            });
            if known {
                count.unchanged += 1;
            } else {
                count.added += 1;
                new.push(entry);
            }
        }
        if !new.is_empty() {
            let mut payload = self.payload.clone();
            payload.merge(new)?;
            self.save(payload, now)?;
        }
        Ok(count)
    }

    /// Writes the session's state as a vault file of its own to `target` (export, or saving the
    /// own state after the vault file was changed from outside). Same master password.
    pub fn write_copy(&self, target: &Path, now: i64) -> Result<(), CoreError> {
        let bytes = seal(
            &self.key,
            &self.envelope,
            &self.payload,
            self.generation,
            now,
        )?;
        atomic::write(target, &bytes)
    }

    /// Whether `password` is the master password of this vault.
    pub fn is_master_password(&self, password: &str) -> Result<bool, CoreError> {
        let header = Header {
            version: FORMAT_VERSION,
            kdf: self.envelope.kdf.clone(),
            key: self.envelope.key.clone(),
            data: DataHeader::new(&[0; NONCE_LEN]),
            generation: self.generation,
            written_at: 0,
        };
        match unwrap_key(&header, password) {
            Ok(_) => Ok(true),
            Err(CoreError::VaultWrongPassword) => Ok(false),
            Err(error) => Err(error),
        }
    }

    /// Changes the master password. Salt, password key and data key are all made anew and the
    /// content is encrypted again: an old file and the old password open nothing written from
    /// now on.
    ///
    /// An error means the password was **not** changed: the new file is decrypted with the new
    /// password in memory before it is written. Once it is written, the change counts – what
    /// follows only tidies up and never turns into an error: the earlier states next to the vault
    /// (they still open with the old password) are removed when the file read back from the disk
    /// is exactly what was written; how many are left is returned.
    pub fn change_password(
        &mut self,
        current: &str,
        new: &str,
        params: KdfParams,
        now: i64,
    ) -> Result<PasswordChange, CoreError> {
        if !self.is_master_password(current)? {
            return Err(CoreError::VaultWrongPassword);
        }
        check_new_password(new)?;
        let (key, envelope) = new_envelope(new, params)?;
        let generation = self.generation + 1;
        let bytes = seal(&key, &envelope, &self.payload, generation, now)?;
        if open_bytes(&bytes, new)?.payload.entries != self.payload.entries {
            return Err(CoreError::Vault(
                "the re-encrypted vault does not decrypt to its entries".into(),
            ));
        }
        self.file_hash = self.store.write(&bytes, Some(&self.file_hash))?;
        self.key = key;
        self.envelope = envelope;
        self.generation = generation;

        // From here on the new password is in force.
        let written = self
            .store
            .read()
            .ok()
            .flatten()
            .is_some_and(|on_disk| store::hash(&on_disk) == self.file_hash);
        let removed = written && self.store.remove_states().is_ok();
        let old_states_left = if removed {
            0
        } else {
            self.store.states().map_or(1, |states| states.len())
        };
        Ok(PasswordChange { old_states_left })
    }
}
