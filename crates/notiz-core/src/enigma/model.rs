//! What the vault holds (docs/ENIGMA.md §1, §4): entries, the vault's settings, and the shapes the
//! interface gets to see. Everything secret is overwritten in memory when it is dropped.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use zeroize::{Zeroize, ZeroizeOnDrop, Zeroizing};

use super::{strength, totp};
use crate::error::CoreError;
use crate::mail::account::MailAccount;

/// Newest shape of the content this build reads and writes. Version 2 adds the mail parts
/// (docs/MAIL.md §4). A vault without them is still written as version 1, so app versions from
/// before mail keep opening it; with them, those versions refuse it instead of dropping the mail
/// parts when they write.
pub const PAYLOAD_VERSION: u32 = 2;
const PAYLOAD_VERSION_WITHOUT_MAIL: u32 = 1;
/// The content is padded to a multiple of this, so the file size says little about the entries.
const PADDING: usize = 4096;
/// Earlier passwords kept per entry.
pub const HISTORY_LIMIT: usize = 10;

const MAX_ENTRIES: usize = 50_000;
const MAX_FIELD: usize = 2_000;
const MAX_NOTES: usize = 100_000;
const MAX_TAGS: usize = 20;
const MAX_TAG: usize = 60;

/// One set of credentials.
#[derive(Clone, PartialEq, Eq, Default, Serialize, Deserialize, Zeroize, ZeroizeOnDrop)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub notes: String,
    /// Secret of a one-time code: Base32 or an `otpauth://` address; empty if there is none.
    #[serde(default)]
    pub totp: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub favorite: bool,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub modified_at: i64,
    #[serde(default)]
    pub password_changed_at: i64,
    /// Earlier passwords, newest first.
    #[serde(default)]
    pub history: Vec<OldPassword>,
    /// Set while the entry lies in the vault's trash.
    #[serde(default)]
    pub deleted_at: Option<i64>,
}

impl Entry {
    /// An empty entry made at `now`. (A type that overwrites itself when dropped cannot be built
    /// with `..Default::default()`.)
    pub fn new(id: String, now: i64) -> Self {
        let mut entry = Entry::default();
        entry.id = id;
        entry.created_at = now;
        entry.modified_at = now;
        entry.password_changed_at = now;
        entry
    }
}

// Never prints a secret, e.g. in a failed assertion or a log line.
impl std::fmt::Debug for Entry {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Entry")
            .field("id", &self.id)
            .field("title", &self.title)
            .field("modified_at", &self.modified_at)
            .finish_non_exhaustive()
    }
}

#[derive(Clone, PartialEq, Eq, Default, Serialize, Deserialize, Zeroize, ZeroizeOnDrop)]
#[serde(rename_all = "camelCase")]
pub struct OldPassword {
    #[serde(default)]
    pub password: String,
    /// When it was replaced.
    #[serde(default)]
    pub replaced_at: i64,
}

/// Settings that belong to the vault and travel with it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct VaultSettings {
    /// Minutes without any use after which the vault locks itself.
    pub auto_lock_minutes: u32,
    /// Lock when the ENIGMA area is left.
    pub lock_on_leave: bool,
    /// Seconds after which a copied secret is removed from the clipboard.
    pub clipboard_seconds: u32,
}

impl Default for VaultSettings {
    fn default() -> Self {
        VaultSettings {
            auto_lock_minutes: 5,
            lock_on_leave: true,
            clipboard_seconds: 30,
        }
    }
}

impl VaultSettings {
    /// Keeps the values in a sensible range: the vault never stays open or copied without end.
    pub fn clamped(self) -> Self {
        VaultSettings {
            auto_lock_minutes: self.auto_lock_minutes.clamp(1, 240),
            lock_on_leave: self.lock_on_leave,
            clipboard_seconds: self.clipboard_seconds.clamp(5, 600),
        }
    }
}

/// An entry as the interface sends it when saving.
#[derive(Clone, Default, Deserialize, Zeroize, ZeroizeOnDrop)]
#[serde(rename_all = "camelCase")]
pub struct EntryDraft {
    /// `None` for a new entry.
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub username: String,
    /// `None` keeps the stored password.
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub notes: String,
    /// `None` keeps the stored secret; an empty text removes it.
    #[serde(default)]
    pub totp: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub favorite: bool,
}

/// An entry in a list: nothing secret.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EntrySummary {
    pub id: String,
    pub title: String,
    pub username: String,
    pub url: String,
    pub tags: Vec<String>,
    pub favorite: bool,
    pub modified_at: i64,
    pub password_changed_at: i64,
    pub deleted_at: Option<i64>,
    pub has_totp: bool,
    pub has_notes: bool,
    /// 0 (very weak) to 4 (very strong); `None` without a password.
    pub strength: Option<u8>,
    /// Another entry outside the trash has the same password.
    pub reused: bool,
}

/// An opened entry: the note too, but passwords only on request.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryDetail {
    #[serde(flatten)]
    pub summary: EntrySummary,
    pub notes: String,
    pub created_at: i64,
    /// When each earlier password was replaced, newest first.
    pub history: Vec<i64>,
}

/// What an import or a merge changed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeCount {
    pub added: usize,
    pub updated: usize,
    pub unchanged: usize,
}

/// The random key of the mail store (hex); overwritten when dropped. Empty until the first
/// mail account is saved.
#[derive(Clone, PartialEq, Eq, Default, Serialize, Deserialize, Zeroize, ZeroizeOnDrop)]
#[serde(transparent)]
pub struct MailKey(pub String);

/// The decrypted content of a vault.
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Payload {
    pub version: u32,
    pub entries: Vec<Entry>,
    pub settings: VaultSettings,
    pub mail_accounts: Vec<MailAccount>,
    pub mail_key: MailKey,
}

/// The content as it is written: the mail parts only where there are any (see
/// [`PAYLOAD_VERSION`]).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Written<'a> {
    version: u32,
    entries: &'a [Entry],
    settings: &'a VaultSettings,
    #[serde(skip_serializing_if = "no_accounts")]
    mail_accounts: &'a [MailAccount],
    #[serde(skip_serializing_if = "no_key")]
    mail_key: &'a MailKey,
}

fn no_accounts(accounts: &&[MailAccount]) -> bool {
    accounts.is_empty()
}

fn no_key(key: &&MailKey) -> bool {
    key.0.is_empty()
}

fn refuse(message: &str) -> CoreError {
    CoreError::Vault(message.to_owned())
}

/// An entry from outside (another vault, a CSV file) within the limits of one typed in.
fn check_foreign(entry: &Entry) -> Result<(), CoreError> {
    let invalid =
        |what: &str| CoreError::Vault(format!("an entry of the file is not valid: {what}"));
    if entry.id.is_empty() || entry.id.chars().count() > 100 {
        return Err(invalid("id"));
    }
    for (text, limit) in [
        (&entry.title, MAX_FIELD),
        (&entry.username, MAX_FIELD),
        (&entry.password, MAX_FIELD),
        (&entry.url, MAX_FIELD),
        (&entry.totp, MAX_FIELD),
        (&entry.notes, MAX_NOTES),
    ] {
        if text.chars().count() > limit {
            return Err(invalid("a field is too long"));
        }
    }
    if entry.tags.len() > MAX_TAGS || entry.tags.iter().any(|tag| tag.chars().count() > MAX_TAG) {
        return Err(invalid("tags"));
    }
    if entry.history.len() > HISTORY_LIMIT
        || entry
            .history
            .iter()
            .any(|old| old.password.chars().count() > MAX_FIELD)
    {
        return Err(invalid("password history"));
    }
    Ok(())
}

fn checked_text(text: &str, limit: usize, what: &str) -> Result<String, CoreError> {
    if text.chars().count() > limit {
        return Err(refuse(&format!("{what} is too long")));
    }
    Ok(text.to_owned())
}

/// Tags trimmed, without empty ones and without repeats (ignoring case).
fn clean_tags(tags: &[String]) -> Result<Vec<String>, CoreError> {
    let mut clean: Vec<String> = Vec::new();
    for tag in tags {
        let tag = tag.trim();
        if tag.is_empty()
            || clean
                .iter()
                .any(|known| known.to_lowercase() == tag.to_lowercase())
        {
            continue;
        }
        clean.push(checked_text(tag, MAX_TAG, "a tag")?);
    }
    if clean.len() > MAX_TAGS {
        return Err(refuse("too many tags"));
    }
    Ok(clean)
}

impl Payload {
    pub fn new() -> Self {
        Payload {
            version: PAYLOAD_VERSION,
            ..Payload::default()
        }
    }

    /// The content as it is encrypted: JSON, padded with spaces.
    pub fn to_bytes(&self) -> Result<Zeroizing<Vec<u8>>, CoreError> {
        let estimate: usize = self
            .entries
            .iter()
            .map(|entry| 512 + entry.password.len() * 12 + entry.notes.len() * 2)
            .sum::<usize>()
            + self.mail_accounts.len() * 2048;
        let mut bytes = Zeroizing::new(Vec::with_capacity((estimate + PADDING) * 2));
        let has_mail = !self.mail_accounts.is_empty() || !self.mail_key.0.is_empty();
        let written = Written {
            version: if has_mail {
                PAYLOAD_VERSION
            } else {
                PAYLOAD_VERSION_WITHOUT_MAIL
            },
            entries: &self.entries,
            settings: &self.settings,
            mail_accounts: &self.mail_accounts,
            mail_key: &self.mail_key,
        };
        serde_json::to_writer(&mut *bytes, &written)
            .map_err(|error| refuse(&format!("the content could not be written: {error}")))?;
        let padded = bytes.len().div_ceil(PADDING).max(1) * PADDING;
        bytes.resize(padded, b' ');
        Ok(bytes)
    }

    pub fn from_bytes(bytes: &[u8]) -> Result<Self, CoreError> {
        #[derive(Deserialize)]
        struct VersionOnly {
            #[serde(default)]
            version: u32,
        }
        let damaged = || CoreError::VaultDamaged("unreadable content".into());
        let version = serde_json::from_slice::<VersionOnly>(bytes)
            .map_err(|_| damaged())?
            .version;
        if version > PAYLOAD_VERSION {
            return Err(CoreError::VaultTooNew {
                found: version,
                supported: PAYLOAD_VERSION,
            });
        }
        serde_json::from_slice(bytes).map_err(|_| damaged())
    }

    fn entry(&self, id: &str) -> Result<&Entry, CoreError> {
        self.entries
            .iter()
            .find(|entry| entry.id == id)
            .ok_or_else(|| refuse("unknown entry"))
    }

    pub fn secret_entry(&self, id: &str) -> Result<&Entry, CoreError> {
        self.entry(id)
    }

    /// How often each password is used by entries outside the trash.
    fn password_uses(&self) -> HashMap<&str, usize> {
        let mut uses = HashMap::new();
        for entry in &self.entries {
            if entry.deleted_at.is_none() && !entry.password.is_empty() {
                *uses.entry(entry.password.as_str()).or_insert(0) += 1;
            }
        }
        uses
    }

    fn summary(entry: &Entry, uses: &HashMap<&str, usize>) -> EntrySummary {
        EntrySummary {
            id: entry.id.clone(),
            title: entry.title.clone(),
            username: entry.username.clone(),
            url: entry.url.clone(),
            tags: entry.tags.clone(),
            favorite: entry.favorite,
            modified_at: entry.modified_at,
            password_changed_at: entry.password_changed_at,
            deleted_at: entry.deleted_at,
            has_totp: !entry.totp.is_empty(),
            has_notes: !entry.notes.is_empty(),
            strength: (!entry.password.is_empty()).then(|| strength::score(&entry.password)),
            reused: entry.deleted_at.is_none()
                && uses
                    .get(entry.password.as_str())
                    .is_some_and(|count| *count > 1),
        }
    }

    /// All entries for the list, those in the trash included.
    pub fn summaries(&self) -> Vec<EntrySummary> {
        let uses = self.password_uses();
        self.entries
            .iter()
            .map(|entry| Self::summary(entry, &uses))
            .collect()
    }

    pub fn detail(&self, id: &str) -> Result<EntryDetail, CoreError> {
        let entry = self.entry(id)?;
        Ok(EntryDetail {
            summary: Self::summary(entry, &self.password_uses()),
            notes: entry.notes.clone(),
            created_at: entry.created_at,
            history: entry.history.iter().map(|old| old.replaced_at).collect(),
        })
    }

    /// Adds the entry of `draft` or changes the stored one; returns its id. A replaced password
    /// moves into the entry's history.
    pub fn apply(
        &mut self,
        draft: &EntryDraft,
        new_id: String,
        now: i64,
    ) -> Result<String, CoreError> {
        let title = checked_text(draft.title.trim(), MAX_FIELD, "the title")?;
        let username = checked_text(&draft.username, MAX_FIELD, "the user name")?;
        let url = checked_text(draft.url.trim(), MAX_FIELD, "the address")?;
        let notes = checked_text(&draft.notes, MAX_NOTES, "the note")?;
        let tags = clean_tags(&draft.tags)?;
        if let Some(password) = &draft.password {
            checked_text(password, MAX_FIELD, "the password")?;
        }
        if let Some(secret) = &draft.totp {
            checked_text(secret, MAX_FIELD, "the one-time code secret")?;
            if !secret.trim().is_empty() {
                totp::parse(secret)?;
            }
        }

        let index = match &draft.id {
            Some(id) => self
                .entries
                .iter()
                .position(|entry| &entry.id == id)
                .ok_or_else(|| refuse("unknown entry"))?,
            None => {
                if self.entries.len() >= MAX_ENTRIES {
                    return Err(refuse("the vault is full"));
                }
                self.entries.push(Entry::new(new_id, now));
                self.entries.len() - 1
            }
        };
        let entry = &mut self.entries[index];
        entry.title = title;
        entry.username = username;
        entry.url = url;
        entry.notes = notes;
        entry.tags = tags;
        entry.favorite = draft.favorite;
        entry.modified_at = now;
        if let Some(password) = &draft.password
            && *password != entry.password
        {
            let old = std::mem::replace(&mut entry.password, password.clone());
            if !old.is_empty() {
                entry.history.insert(
                    0,
                    OldPassword {
                        password: old,
                        replaced_at: now,
                    },
                );
                entry.history.truncate(HISTORY_LIMIT);
            }
            entry.password_changed_at = now;
        }
        if let Some(secret) = &draft.totp {
            entry.totp = secret.trim().to_owned();
        }
        Ok(entry.id.clone())
    }

    /// Moves entries into the trash or back. Unknown ids are an error: nothing is changed then.
    pub fn set_trashed(
        &mut self,
        ids: &[String],
        trashed: bool,
        now: i64,
    ) -> Result<(), CoreError> {
        for id in ids {
            self.entry(id)?;
        }
        for entry in &mut self.entries {
            if ids.contains(&entry.id) {
                entry.deleted_at = trashed.then_some(now);
                entry.modified_at = now;
            }
        }
        Ok(())
    }

    /// Removes entries for good – only ones that lie in the trash (the interface asks before).
    pub fn purge(&mut self, ids: &[String]) -> Result<usize, CoreError> {
        for id in ids {
            if self.entry(id)?.deleted_at.is_none() {
                return Err(refuse("only entries in the trash can be removed for good"));
            }
        }
        let before = self.entries.len();
        self.entries.retain(|entry| !ids.contains(&entry.id));
        Ok(before - self.entries.len())
    }

    /// Takes in entries from another vault or a file: new ids are added; of two entries with the
    /// same id the one changed last wins. The entries are checked against the same limits as
    /// entries typed in; if one does not fit, nothing is taken.
    pub fn merge(&mut self, incoming: Vec<Entry>) -> Result<MergeCount, CoreError> {
        for entry in &incoming {
            check_foreign(entry)?;
        }
        let mut count = MergeCount::default();
        for entry in incoming {
            match self.entries.iter_mut().find(|own| own.id == entry.id) {
                Some(own) if entry.modified_at > own.modified_at => {
                    *own = entry;
                    count.updated += 1;
                }
                Some(_) => count.unchanged += 1,
                None => {
                    if self.entries.len() >= MAX_ENTRIES {
                        return Err(refuse("the vault is full"));
                    }
                    self.entries.push(entry);
                    count.added += 1;
                }
            }
        }
        Ok(count)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    fn draft(title: &str, password: &str) -> EntryDraft {
        let mut draft = EntryDraft::default();
        draft.title = title.into();
        draft.username = "ada".into();
        draft.password = Some(password.into());
        draft
    }

    fn change(id: &str, title: &str, password: Option<&str>) -> EntryDraft {
        let mut draft = draft(title, "");
        draft.id = Some(id.into());
        draft.password = password.map(Into::into);
        draft
    }

    #[test]
    fn the_content_is_padded_and_read_back() {
        let mut payload = Payload::new();
        payload
            .apply(&draft("Bank", "geheim-1"), "e1".into(), 10)
            .unwrap();
        let bytes = payload.to_bytes().unwrap();
        assert_eq!(bytes.len(), PADDING);
        let read = Payload::from_bytes(&bytes).unwrap();
        assert_eq!(read.entries, payload.entries);
        assert_eq!(read.settings, VaultSettings::default());

        // A second small entry does not change the size.
        payload
            .apply(&draft("Post", "geheim-2"), "e2".into(), 11)
            .unwrap();
        assert_eq!(payload.to_bytes().unwrap().len(), PADDING);
    }

    #[test]
    fn mail_parts_are_written_only_where_there_are_any() {
        let mut payload = Payload::new();
        payload
            .apply(&draft("Bank", "geheim-1"), "e1".into(), 10)
            .unwrap();
        let plain = payload.to_bytes().unwrap();
        let text = String::from_utf8_lossy(&plain);
        assert!(text.contains(r#""version":1"#), "{text}");
        assert!(!text.contains("mail"));

        let mut account = MailAccount::default();
        account.id = "m1".into();
        account.password = "postfach-geheim".into();
        payload.mail_accounts.push(account);
        payload.mail_key = MailKey("ab".repeat(32));
        let with_mail = payload.to_bytes().unwrap();
        let text = String::from_utf8_lossy(&with_mail);
        assert!(text.contains(r#""version":2"#));
        let read = Payload::from_bytes(&with_mail).unwrap();
        assert_eq!(read.mail_accounts.len(), 1);
        assert_eq!(read.mail_accounts[0].password, "postfach-geheim");
        assert_eq!(read.mail_key.0, "ab".repeat(32));
        assert_eq!(read.entries, payload.entries);
    }

    #[test]
    fn newer_or_unreadable_content_is_refused() {
        assert!(matches!(
            Payload::from_bytes(br#"{"version": 3, "entries": []}"#),
            Err(CoreError::VaultTooNew { found: 3, .. })
        ));
        assert!(matches!(
            Payload::from_bytes(b"kein json"),
            Err(CoreError::VaultDamaged(_))
        ));
    }

    #[test]
    fn a_replaced_password_moves_into_the_history() {
        let mut payload = Payload::new();
        let id = payload
            .apply(&draft("Bank", "erstes"), "e1".into(), 10)
            .unwrap();
        // Saving without a password keeps it; the same password is no change.
        payload
            .apply(&change(&id, "Bank neu", None), String::new(), 20)
            .unwrap();
        payload
            .apply(&change(&id, "Bank neu", Some("erstes")), String::new(), 21)
            .unwrap();
        let entry = payload.secret_entry(&id).unwrap();
        assert_eq!(
            (entry.title.as_str(), entry.password.as_str()),
            ("Bank neu", "erstes")
        );
        assert!(entry.history.is_empty());
        assert_eq!(entry.password_changed_at, 10);

        for (round, password) in (0..12).map(|round| (round, format!("neu-{round}"))) {
            payload
                .apply(
                    &change(&id, "Bank neu", Some(&password)),
                    String::new(),
                    30 + round,
                )
                .unwrap();
        }
        let entry = payload.secret_entry(&id).unwrap();
        assert_eq!(entry.password, "neu-11");
        assert_eq!(entry.history.len(), HISTORY_LIMIT);
        assert_eq!(entry.history[0].password, "neu-10");
        assert_eq!(entry.password_changed_at, 41);
        assert_eq!(payload.detail(&id).unwrap().history.len(), HISTORY_LIMIT);
    }

    #[test]
    fn summaries_show_no_secret_and_flag_weak_and_reused_passwords() {
        let mut payload = Payload::new();
        payload
            .apply(&draft("A", "passwort"), "a".into(), 1)
            .unwrap();
        payload
            .apply(&draft("B", "gT7#kQ2!xV9$mN4@wZ6&"), "b".into(), 1)
            .unwrap();
        payload
            .apply(&draft("C", "gT7#kQ2!xV9$mN4@wZ6&"), "c".into(), 1)
            .unwrap();
        payload.apply(&draft("D", ""), "d".into(), 1).unwrap();
        let summaries = payload.summaries();
        let text = serde_json::to_string(&summaries).unwrap();
        assert!(!text.contains("passwort") && !text.contains("gT7#"));
        let by_id = |id: &str| summaries.iter().find(|entry| entry.id == id).unwrap();
        assert_eq!(by_id("a").strength, Some(0));
        assert!(!by_id("a").reused);
        assert_eq!(by_id("b").strength, Some(4));
        assert!(by_id("b").reused && by_id("c").reused);
        assert_eq!(by_id("d").strength, None);

        // An entry in the trash no longer counts as a second use.
        payload.set_trashed(&["c".into()], true, 2).unwrap();
        assert!(!payload.summaries().iter().any(|entry| entry.reused));
    }

    #[test]
    fn deleting_goes_through_the_trash() {
        let mut payload = Payload::new();
        let id = payload.apply(&draft("Bank", "x"), "e1".into(), 1).unwrap();
        // Not in the trash: cannot be removed for good.
        assert!(payload.purge(std::slice::from_ref(&id)).is_err());
        assert!(payload.set_trashed(&["fehlt".into()], true, 2).is_err());
        payload
            .set_trashed(std::slice::from_ref(&id), true, 2)
            .unwrap();
        assert_eq!(payload.summaries()[0].deleted_at, Some(2));
        payload
            .set_trashed(std::slice::from_ref(&id), false, 3)
            .unwrap();
        assert_eq!(payload.summaries()[0].deleted_at, None);
        payload
            .set_trashed(std::slice::from_ref(&id), true, 4)
            .unwrap();
        assert_eq!(payload.purge(std::slice::from_ref(&id)).unwrap(), 1);
        assert!(payload.entries.is_empty());
    }

    #[test]
    fn input_is_cleaned_and_checked() {
        let mut payload = Payload::new();
        let mut entry = draft("  Bank  ", "x");
        entry.tags = vec![
            " Geld ".into(),
            "geld".into(),
            String::new(),
            "Privat".into(),
        ];
        let id = payload.apply(&entry, "e1".into(), 1).unwrap();
        let stored = payload.secret_entry(&id).unwrap();
        assert_eq!(stored.title, "Bank");
        assert_eq!(stored.tags, ["Geld", "Privat"]);

        let mut too_long = draft("Bank", "x");
        too_long.title = "x".repeat(MAX_FIELD + 1);
        assert!(payload.apply(&too_long, "e2".into(), 1).is_err());
        let mut bad_code = draft("Bank", "x");
        bad_code.totp = Some("kein base32 !!".into());
        assert!(payload.apply(&bad_code, "e3".into(), 1).is_err());
        assert!(
            payload
                .apply(&change("fehlt", "Bank", None), String::new(), 1)
                .is_err()
        );
        assert_eq!(payload.entries.len(), 1);
    }

    #[test]
    fn merging_adds_new_entries_and_keeps_the_newer_of_two() {
        let mut own = Payload::new();
        own.apply(&draft("Bank", "alt"), "e1".into(), 10).unwrap();
        own.apply(&draft("Post", "bleibt"), "e2".into(), 50)
            .unwrap();
        let mut other = Payload::new();
        other.apply(&draft("Bank", "alt"), "e1".into(), 10).unwrap();
        other
            .apply(&change("e1", "Bank", Some("neuer")), String::new(), 20)
            .unwrap();
        other
            .apply(&draft("Post", "aelter"), "e2".into(), 40)
            .unwrap();
        other.apply(&draft("Shop", "dazu"), "e3".into(), 5).unwrap();

        let count = own.merge(other.entries.clone()).unwrap();
        assert_eq!(
            count,
            MergeCount {
                added: 1,
                updated: 1,
                unchanged: 1
            }
        );
        assert_eq!(own.secret_entry("e1").unwrap().password, "neuer");
        assert_eq!(own.secret_entry("e2").unwrap().password, "bleibt");
        assert_eq!(own.secret_entry("e3").unwrap().password, "dazu");
    }

    #[test]
    fn foreign_entries_beyond_the_limits_are_refused_as_a_whole() {
        let mut own = Payload::new();
        own.apply(&draft("Bank", "x"), "e1".into(), 1).unwrap();
        let good = Entry::new("neu".into(), 2);
        let mut long = Entry::new("lang".into(), 2);
        long.title = "x".repeat(MAX_FIELD + 1);
        let mut tags = Entry::new("tags".into(), 2);
        tags.tags = (0..=MAX_TAGS).map(|tag| tag.to_string()).collect();
        let nameless = Entry::new(String::new(), 2);
        for bad in [long, tags, nameless] {
            assert!(own.merge(vec![good.clone(), bad]).is_err());
            assert_eq!(own.entries.len(), 1);
        }
        assert_eq!(own.merge(vec![good]).unwrap().added, 1);
    }

    #[test]
    fn settings_stay_in_range() {
        let wild = VaultSettings {
            auto_lock_minutes: 0,
            lock_on_leave: false,
            clipboard_seconds: 100_000,
        }
        .clamped();
        assert_eq!((wild.auto_lock_minutes, wild.clipboard_seconds), (1, 600));
    }

    #[test]
    fn printing_an_entry_never_shows_its_secrets() {
        let mut payload = Payload::new();
        payload
            .apply(&draft("Bank", "streng-geheim"), "e1".into(), 1)
            .unwrap();
        let printed = format!("{:?}", payload.entries[0]);
        assert!(printed.contains("Bank") && !printed.contains("streng-geheim"));
    }
}
