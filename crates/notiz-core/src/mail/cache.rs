//! The encrypted mail store `mail/mail.sqlite` (docs/MAIL.md §4). In plain text it holds only
//! what matching with the server needs (ids, UIDs, flags, dates, sizes); folder names, heads,
//! mails and drafts are sealed one by one with the mail key from the vault. Encrypting and
//! decrypting happen in `enigma` ([`SecretKey::seal_blob`], [`SecretKey::open_blob`]).
//!
//! The store is a separate database next to the workspace, not part of it: it is a cache of the
//! servers (except drafts), so it has one connection of its own instead of the writer thread.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use super::compose::Draft;
use super::imap::{RemoteFolder, Role, flags};
use super::parse::Summary;
use super::sync::FolderUpdate;
use super::{MailFailure, mail_error, utf7};
use crate::enigma::crypto::SecretKey;
use crate::error::CoreError;

const FILE: &str = "mail.sqlite";
const SCHEMA_VERSION: i64 = 1;
const CHECK: &[u8] = b"al:turing mail store";
/// Newest mails kept per folder until "load older" asks for more.
pub const WINDOW: u32 = 500;
/// Most mails a folder keeps at all; "load older" stops there.
const MAX_WINDOW: u32 = 20_000;
/// Bodies larger than this are fetched again each time instead of being kept.
const MAX_KEPT_BODY: usize = 25 * 1024 * 1024;
const MAX_DRAFTS: usize = 1_000;

const SCHEMA: &str = "
CREATE TABLE meta (key TEXT PRIMARY KEY, value BLOB NOT NULL) STRICT;
CREATE TABLE folders (
    id INTEGER PRIMARY KEY,
    account TEXT NOT NULL,
    name BLOB NOT NULL,
    role TEXT,
    selectable INTEGER NOT NULL,
    position INTEGER NOT NULL,
    uid_validity INTEGER NOT NULL DEFAULT 0,
    wanted INTEGER NOT NULL DEFAULT 500,
    total INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX folders_by_account ON folders(account, position);
CREATE TABLE messages (
    id INTEGER PRIMARY KEY,
    folder INTEGER NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
    uid INTEGER NOT NULL,
    flags INTEGER NOT NULL,
    received INTEGER NOT NULL,
    size INTEGER NOT NULL,
    summary BLOB NOT NULL,
    body BLOB,
    UNIQUE (folder, uid)
) STRICT;
CREATE INDEX messages_by_date ON messages(folder, received DESC, uid DESC);
CREATE TABLE drafts (
    id TEXT PRIMARY KEY,
    account TEXT NOT NULL,
    modified INTEGER NOT NULL,
    content BLOB NOT NULL
) STRICT;
";

/// A folder as the store knows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub id: i64,
    pub account: String,
    /// The name as the server writes it; used in commands, never shown.
    #[serde(skip)]
    pub name: String,
    /// The readable name with its parents, e.g. "Archiv/2026".
    pub label: String,
    pub delimiter: Option<String>,
    pub role: Option<Role>,
    pub selectable: bool,
    /// Mails in the folder on the server.
    pub total: u32,
    /// Unread mails among those in the store.
    pub unread: u32,
    #[serde(skip)]
    pub uid_validity: u32,
    #[serde(skip)]
    pub wanted: u32,
}

/// The sealed part of a folder.
#[derive(Serialize, Deserialize)]
struct FolderName {
    name: String,
    label: String,
    delimiter: Option<String>,
}

/// One line of a folder's list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub folder: i64,
    pub uid: u32,
    pub flags: u8,
    /// Arrival at the server, in milliseconds.
    pub received: i64,
    pub size: u32,
    pub summary: Summary,
}

/// A stored draft as the list shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftItem {
    pub id: String,
    pub account: String,
    pub modified: i64,
    pub draft: Draft,
}

/// What the store knows of a folder before it is matched with the server.
#[derive(Debug, Clone, Default)]
pub struct FolderState {
    pub uid_validity: u32,
    pub wanted: u32,
    pub known: HashMap<u32, u8>,
}

pub struct MailCache {
    conn: Connection,
    key: SecretKey,
}

fn damaged(what: &str) -> CoreError {
    mail_error(
        MailFailure::Invalid,
        &format!("the mail store is damaged ({what})"),
    )
}

fn folder_aad(account: &str, id: i64) -> Vec<u8> {
    format!("mail|folder|{account}|{id}").into_bytes()
}

fn summary_aad(folder: i64, uid: u32) -> Vec<u8> {
    format!("mail|summary|{folder}|{uid}").into_bytes()
}

fn body_aad(folder: i64, uid: u32) -> Vec<u8> {
    format!("mail|body|{folder}|{uid}").into_bytes()
}

fn draft_aad(account: &str, id: &str) -> Vec<u8> {
    format!("mail|draft|{account}|{id}").into_bytes()
}

/// Opens the file and tells whether `key` opens it: `Ok(None)` for a store of another key.
fn open_existing(path: &Path, key: &SecretKey) -> Result<Option<Connection>, CoreError> {
    let conn = Connection::open(path)?;
    crate::db::apply_pragmas(&conn)?;
    let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    if version > SCHEMA_VERSION {
        return Err(mail_error(
            MailFailure::Invalid,
            "the mail store was written by a newer app version",
        ));
    }
    if version == 0 {
        return Ok(None);
    }
    let check: Option<Vec<u8>> = conn
        .query_row("SELECT value FROM meta WHERE key = 'check'", [], |row| {
            row.get(0)
        })
        .optional()
        .unwrap_or(None);
    let opens = check
        .and_then(|blob| key.open_blob(&blob, b"mail|check"))
        .is_some_and(|plain| plain.as_slice() == CHECK);
    Ok(opens.then_some(conn))
}

/// Moves a store that cannot be read aside, with its journal files; it is never deleted.
fn move_aside(path: &Path, now: i64) -> Result<PathBuf, CoreError> {
    let folder = path.parent().unwrap_or(Path::new("."));
    let target = folder.join(format!("mail-{now}.unreadable.sqlite"));
    std::fs::rename(path, &target)?;
    for suffix in ["-wal", "-shm"] {
        let journal = folder.join(format!("{FILE}{suffix}"));
        if journal.exists() {
            let moved = folder.join(format!("mail-{now}.unreadable.sqlite{suffix}"));
            std::fs::rename(journal, moved)?;
        }
    }
    Ok(target)
}

fn role_text(role: Option<Role>) -> Option<&'static str> {
    role.map(Role::as_str)
}

impl MailCache {
    /// Opens (or makes) the store in `dir` with `key`. A store the key does not open – e.g. of
    /// another vault – is moved aside and a new one is made; its path is returned.
    pub fn open(
        dir: &Path,
        key: SecretKey,
        now: i64,
    ) -> Result<(MailCache, Option<PathBuf>), CoreError> {
        std::fs::create_dir_all(dir)?;
        let path = dir.join(FILE);
        let mut moved = None;
        if path.exists() {
            match open_existing(&path, &key)? {
                Some(conn) => return Ok((MailCache::ready(conn, key)?, None)),
                None => moved = Some(move_aside(&path, now)?),
            }
        }
        let conn = Connection::open(&path)?;
        crate::db::apply_pragmas(&conn)?;
        conn.execute_batch(SCHEMA)?;
        conn.execute(
            "INSERT INTO meta (key, value) VALUES ('check', ?1)",
            params![key.seal_blob(CHECK, b"mail|check")?],
        )?;
        conn.pragma_update(None, "user_version", SCHEMA_VERSION)?;
        Ok((MailCache::ready(conn, key)?, moved))
    }

    fn ready(conn: Connection, key: SecretKey) -> Result<MailCache, CoreError> {
        // Removed mails are overwritten in the file, not only marked free.
        conn.pragma_update(None, "secure_delete", "ON")?;
        Ok(MailCache { conn, key })
    }

    fn seal_json<T: Serialize>(&self, value: &T, aad: &[u8]) -> Result<Vec<u8>, CoreError> {
        let plain =
            Zeroizing::new(serde_json::to_vec(value).map_err(|error| damaged(&error.to_string()))?);
        self.key.seal_blob(&plain, aad)
    }

    fn open_json<T: for<'de> Deserialize<'de>>(
        &self,
        blob: &[u8],
        aad: &[u8],
    ) -> Result<T, CoreError> {
        let plain = self
            .key
            .open_blob(blob, aad)
            .ok_or_else(|| damaged("an entry does not open"))?;
        serde_json::from_slice(&plain).map_err(|_| damaged("an entry is unreadable"))
    }

    /// The folders of an account in the order of the server.
    pub fn folders(&self, account: &str) -> Result<Vec<Folder>, CoreError> {
        let mut unread: HashMap<i64, u32> = HashMap::new();
        let mut statement = self.conn.prepare(
            "SELECT m.folder, COUNT(*) FROM messages m JOIN folders f ON f.id = m.folder
             WHERE f.account = ?1 AND (m.flags & ?2) = 0 GROUP BY m.folder",
        )?;
        let rows = statement.query_map(params![account, flags::SEEN], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, u32>(1)?))
        })?;
        for row in rows {
            let (folder, count) = row?;
            unread.insert(folder, count);
        }
        let mut statement = self.conn.prepare(
            "SELECT id, name, role, selectable, uid_validity, wanted, total FROM folders
             WHERE account = ?1 ORDER BY position",
        )?;
        let rows = statement.query_map(params![account], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, Vec<u8>>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, bool>(3)?,
                row.get::<_, u32>(4)?,
                row.get::<_, u32>(5)?,
                row.get::<_, u32>(6)?,
            ))
        })?;
        let mut folders = Vec::new();
        for row in rows {
            let (id, sealed, role, selectable, uid_validity, wanted, total) = row?;
            let name: FolderName = self.open_json(&sealed, &folder_aad(account, id))?;
            folders.push(Folder {
                id,
                account: account.to_owned(),
                name: name.name,
                label: name.label,
                delimiter: name.delimiter,
                role: role.as_deref().and_then(Role::parse),
                selectable,
                total,
                unread: unread.get(&id).copied().unwrap_or(0),
                uid_validity,
                wanted,
            });
        }
        Ok(folders)
    }

    /// One folder, with the account it belongs to.
    pub fn folder(&self, id: i64) -> Result<Folder, CoreError> {
        let account: String = self
            .conn
            .query_row(
                "SELECT account FROM folders WHERE id = ?1",
                params![id],
                |row| row.get(0),
            )
            .optional()?
            .ok_or_else(|| mail_error(MailFailure::Gone, "the folder is no longer there"))?;
        self.folders(&account)?
            .into_iter()
            .find(|folder| folder.id == id)
            .ok_or_else(|| mail_error(MailFailure::Gone, "the folder is no longer there"))
    }

    /// Takes over the folder list of the server: new folders are added, changed ones updated,
    /// folders gone from the server removed with their mails.
    pub fn set_folders(
        &mut self,
        account: &str,
        remote: &[RemoteFolder],
    ) -> Result<Vec<Folder>, CoreError> {
        let known: HashMap<String, i64> = self
            .folders(account)?
            .into_iter()
            .map(|folder| (folder.name, folder.id))
            .collect();
        let mut sealed = Vec::with_capacity(remote.len());
        let transaction = self.conn.transaction()?;
        for (position, folder) in remote.iter().enumerate() {
            let id = match known.get(&folder.name) {
                Some(&id) => {
                    transaction.execute(
                        "UPDATE folders SET role = ?2, selectable = ?3, position = ?4 WHERE id = ?1",
                        params![id, role_text(folder.role), folder.selectable, position as i64],
                    )?;
                    id
                }
                None => {
                    transaction.execute(
                        "INSERT INTO folders (account, name, role, selectable, position, wanted)
                         VALUES (?1, x'', ?2, ?3, ?4, ?5)",
                        params![
                            account,
                            role_text(folder.role),
                            folder.selectable,
                            position as i64,
                            WINDOW
                        ],
                    )?;
                    transaction.last_insert_rowid()
                }
            };
            sealed.push((id, folder));
        }
        for (id, folder) in &sealed {
            let name = FolderName {
                name: folder.name.clone(),
                label: if folder.label.is_empty() {
                    utf7::decode(&folder.name)
                } else {
                    folder.label.clone()
                },
                delimiter: folder.delimiter.clone(),
            };
            let plain = Zeroizing::new(
                serde_json::to_vec(&name).map_err(|error| damaged(&error.to_string()))?,
            );
            let blob = self.key.seal_blob(&plain, &folder_aad(account, *id))?;
            transaction.execute(
                "UPDATE folders SET name = ?2 WHERE id = ?1",
                params![id, blob],
            )?;
        }
        let kept: Vec<i64> = sealed.iter().map(|(id, _)| *id).collect();
        for id in known.values() {
            if !kept.contains(id) {
                transaction.execute("DELETE FROM folders WHERE id = ?1", params![id])?;
            }
        }
        transaction.commit()?;
        self.folders(account)
    }

    /// What the store knows of a folder, for matching it with the server.
    pub fn folder_state(&self, folder: i64) -> Result<FolderState, CoreError> {
        let (uid_validity, wanted): (u32, u32) = self
            .conn
            .query_row(
                "SELECT uid_validity, wanted FROM folders WHERE id = ?1",
                params![folder],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?
            .ok_or_else(|| mail_error(MailFailure::Gone, "the folder is no longer there"))?;
        let mut statement = self
            .conn
            .prepare("SELECT uid, flags FROM messages WHERE folder = ?1")?;
        let known = statement
            .query_map(params![folder], |row| {
                Ok((row.get::<_, u32>(0)?, row.get::<_, u8>(1)?))
            })?
            .collect::<Result<HashMap<_, _>, _>>()?;
        Ok(FolderState {
            uid_validity,
            wanted,
            known,
        })
    }

    /// Writes what matching with the server found, all in one transaction.
    pub fn apply(&mut self, folder: i64, update: &FolderUpdate) -> Result<(), CoreError> {
        let mut sealed = Vec::with_capacity(update.new.len());
        for message in &update.new {
            sealed.push(self.seal_json(&message.summary, &summary_aad(folder, message.uid))?);
        }
        let transaction = self.conn.transaction()?;
        if update.reset {
            transaction.execute("DELETE FROM messages WHERE folder = ?1", params![folder])?;
        }
        transaction.execute(
            "UPDATE folders SET uid_validity = ?2, total = ?3 WHERE id = ?1",
            params![folder, update.uid_validity, update.total],
        )?;
        for uid in &update.removed {
            transaction.execute(
                "DELETE FROM messages WHERE folder = ?1 AND uid = ?2",
                params![folder, uid],
            )?;
        }
        for (uid, bits) in &update.flags {
            transaction.execute(
                "UPDATE messages SET flags = ?3 WHERE folder = ?1 AND uid = ?2",
                params![folder, uid, bits],
            )?;
        }
        for (message, blob) in update.new.iter().zip(sealed) {
            transaction.execute(
                "INSERT INTO messages (folder, uid, flags, received, size, summary)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT (folder, uid) DO UPDATE SET flags = excluded.flags,
                     received = excluded.received, size = excluded.size,
                     summary = excluded.summary, body = NULL",
                params![
                    folder,
                    message.uid,
                    message.flags,
                    message.received,
                    message.size,
                    blob
                ],
            )?;
        }
        transaction.commit()?;
        Ok(())
    }

    fn item(&self, row: (i64, u32, u8, i64, u32, Vec<u8>)) -> Result<Item, CoreError> {
        let (folder, uid, flags, received, size, sealed) = row;
        Ok(Item {
            summary: self.open_json(&sealed, &summary_aad(folder, uid))?,
            folder,
            uid,
            flags,
            received,
            size,
        })
    }

    fn items(&self, sql: &str, parameters: impl rusqlite::Params) -> Result<Vec<Item>, CoreError> {
        let mut statement = self.conn.prepare(sql)?;
        let rows = statement
            .query_map(parameters, |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows.into_iter().map(|row| self.item(row)).collect()
    }

    /// A page of a folder's list, newest first.
    pub fn list(&self, folder: i64, offset: u32, limit: u32) -> Result<Vec<Item>, CoreError> {
        self.items(
            "SELECT folder, uid, flags, received, size, summary FROM messages WHERE folder = ?1
             ORDER BY received DESC, uid DESC LIMIT ?2 OFFSET ?3",
            params![folder, limit.min(1000), offset],
        )
    }

    /// One line of the list.
    pub fn item_of(&self, folder: i64, uid: u32) -> Result<Item, CoreError> {
        self.items(
            "SELECT folder, uid, flags, received, size, summary FROM messages
             WHERE folder = ?1 AND uid = ?2",
            params![folder, uid],
        )?
        .pop()
        .ok_or_else(|| mail_error(MailFailure::Gone, "the mail is no longer there"))
    }

    /// Mails of an account whose sender, recipients or subject contain every word of `query`
    /// (ignoring case), newest first. Heads are decrypted for this in memory only.
    pub fn search(&self, account: &str, query: &str, limit: usize) -> Result<Vec<Item>, CoreError> {
        let words: Vec<String> = query.split_whitespace().map(str::to_lowercase).collect();
        if words.is_empty() {
            return Ok(Vec::new());
        }
        let all = self.items(
            "SELECT m.folder, m.uid, m.flags, m.received, m.size, m.summary FROM messages m
             JOIN folders f ON f.id = m.folder WHERE f.account = ?1
             ORDER BY m.received DESC, m.uid DESC",
            params![account],
        )?;
        Ok(all
            .into_iter()
            .filter(|item| {
                let summary = &item.summary;
                let mut text = summary.subject.to_lowercase();
                for person in summary.from.iter().chain(&summary.to).chain(&summary.cc) {
                    text.push(' ');
                    text.push_str(&person.name.to_lowercase());
                    text.push(' ');
                    text.push_str(&person.address.to_lowercase());
                }
                words.iter().all(|word| text.contains(word))
            })
            .take(limit)
            .collect())
    }

    /// The kept mail, if it was fetched before.
    pub fn body(&self, folder: i64, uid: u32) -> Result<Option<Zeroizing<Vec<u8>>>, CoreError> {
        let sealed: Option<Option<Vec<u8>>> = self
            .conn
            .query_row(
                "SELECT body FROM messages WHERE folder = ?1 AND uid = ?2",
                params![folder, uid],
                |row| row.get(0),
            )
            .optional()?;
        match sealed.flatten() {
            Some(blob) => Ok(Some(
                self.key
                    .open_blob(&blob, &body_aad(folder, uid))
                    .ok_or_else(|| damaged("a mail does not open"))?,
            )),
            None => Ok(None),
        }
    }

    /// Keeps a fetched mail (unless it is very large).
    pub fn store_body(&self, folder: i64, uid: u32, raw: &[u8]) -> Result<(), CoreError> {
        if raw.len() > MAX_KEPT_BODY {
            return Ok(());
        }
        let blob = self.key.seal_blob(raw, &body_aad(folder, uid))?;
        self.conn.execute(
            "UPDATE messages SET body = ?3 WHERE folder = ?1 AND uid = ?2",
            params![folder, uid, blob],
        )?;
        Ok(())
    }

    /// Sets or clears `flag` on these mails (after the server did).
    pub fn set_flag(&self, folder: i64, uids: &[u32], flag: u8, on: bool) -> Result<(), CoreError> {
        let sql = if on {
            "UPDATE messages SET flags = flags | ?3 WHERE folder = ?1 AND uid = ?2"
        } else {
            "UPDATE messages SET flags = flags & ~?3 WHERE folder = ?1 AND uid = ?2"
        };
        for uid in uids {
            self.conn.execute(sql, params![folder, uid, flag])?;
        }
        Ok(())
    }

    /// Removes these mails from the store (after the server moved or deleted them).
    pub fn remove(&mut self, folder: i64, uids: &[u32]) -> Result<(), CoreError> {
        let transaction = self.conn.transaction()?;
        for uid in uids {
            transaction.execute(
                "DELETE FROM messages WHERE folder = ?1 AND uid = ?2",
                params![folder, uid],
            )?;
        }
        transaction.commit()?;
        Ok(())
    }

    /// Keeps `WINDOW` more mails of a folder from the next sync on. Returns the new number.
    pub fn load_older(&self, folder: i64) -> Result<u32, CoreError> {
        self.conn.execute(
            "UPDATE folders SET wanted = MIN(wanted + ?2, ?3) WHERE id = ?1",
            params![folder, WINDOW, MAX_WINDOW],
        )?;
        Ok(self.conn.query_row(
            "SELECT wanted FROM folders WHERE id = ?1",
            params![folder],
            |row| row.get(0),
        )?)
    }

    /// Saves a draft (a new one if `id` is `None`) and returns its id.
    pub fn save_draft(
        &self,
        id: Option<&str>,
        account: &str,
        draft: &Draft,
        now: i64,
    ) -> Result<String, CoreError> {
        let id = match id {
            Some(id) => id.to_owned(),
            None => {
                let count: i64 = self
                    .conn
                    .query_row("SELECT COUNT(*) FROM drafts", [], |row| row.get(0))?;
                if count as usize >= MAX_DRAFTS {
                    return Err(mail_error(MailFailure::Invalid, "too many drafts"));
                }
                uuid::Uuid::now_v7().to_string()
            }
        };
        if id.is_empty() || id.len() > 100 {
            return Err(mail_error(
                MailFailure::Invalid,
                "the draft id is not valid",
            ));
        }
        let blob = self.seal_json(draft, &draft_aad(account, &id))?;
        self.conn.execute(
            "INSERT INTO drafts (id, account, modified, content) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (id) DO UPDATE SET account = excluded.account,
                 modified = excluded.modified, content = excluded.content",
            params![id, account, now, blob],
        )?;
        Ok(id)
    }

    /// The drafts of an account, newest first.
    pub fn drafts(&self, account: &str) -> Result<Vec<DraftItem>, CoreError> {
        let mut statement = self.conn.prepare(
            "SELECT id, modified, content FROM drafts WHERE account = ?1 ORDER BY modified DESC",
        )?;
        let rows = statement
            .query_map(params![account], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, Vec<u8>>(2)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows.into_iter()
            .map(|(id, modified, sealed)| {
                Ok(DraftItem {
                    draft: self.open_json(&sealed, &draft_aad(account, &id))?,
                    id,
                    account: account.to_owned(),
                    modified,
                })
            })
            .collect()
    }

    /// Removes a draft (after it was sent, or when the user discards it).
    pub fn delete_draft(&self, id: &str) -> Result<(), CoreError> {
        self.conn
            .execute("DELETE FROM drafts WHERE id = ?1", params![id])?;
        Ok(())
    }

    /// Removes everything of an account (after it was removed from the vault; the interface
    /// asks before, as its drafts go with it).
    pub fn remove_account(&mut self, account: &str) -> Result<(), CoreError> {
        let transaction = self.conn.transaction()?;
        transaction.execute("DELETE FROM folders WHERE account = ?1", params![account])?;
        transaction.execute("DELETE FROM drafts WHERE account = ?1", params![account])?;
        transaction.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;
    use crate::mail::parse::Person;
    use crate::mail::sync::NewMessage;

    fn key() -> SecretKey {
        SecretKey::from_slice(&[7u8; 32]).unwrap()
    }

    fn remote(name: &str, role: Option<Role>) -> RemoteFolder {
        RemoteFolder {
            name: name.into(),
            label: utf7::decode(name),
            delimiter: Some("/".into()),
            role,
            selectable: true,
        }
    }

    fn message(uid: u32, subject: &str, seen: bool) -> NewMessage {
        NewMessage {
            uid,
            flags: if seen { flags::SEEN } else { 0 },
            received: i64::from(uid) * 1000,
            size: 100,
            summary: Summary {
                subject: subject.into(),
                from: Some(Person {
                    name: "Anna Beispiel".into(),
                    address: "anna@example.org".into(),
                }),
                ..Summary::default()
            },
        }
    }

    fn update(uid_validity: u32, new: Vec<NewMessage>) -> FolderUpdate {
        FolderUpdate {
            uid_validity,
            total: new.len() as u32,
            reset: false,
            removed: vec![],
            flags: vec![],
            new,
        }
    }

    #[test]
    fn folders_and_mails_are_kept_and_nothing_readable_is_in_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let (mut cache, moved) = MailCache::open(dir.path(), key(), 1).unwrap();
        assert!(moved.is_none());
        let folders = cache
            .set_folders(
                "a1",
                &[
                    remote("INBOX", Some(Role::Inbox)),
                    remote("Entw&APw-rfe", Some(Role::Drafts)),
                ],
            )
            .unwrap();
        assert_eq!(folders.len(), 2);
        assert_eq!(folders[1].label, "Entwürfe");
        let inbox = folders[0].id;
        cache
            .apply(
                inbox,
                &update(
                    9,
                    vec![
                        message(1, "Vertraulicher Betreff", true),
                        message(2, "Zweite Mail", false),
                    ],
                ),
            )
            .unwrap();
        cache
            .store_body(inbox, 2, b"Subject: Zweite Mail\r\n\r\nGeheimer Inhalt")
            .unwrap();
        cache
            .save_draft(
                None,
                "a1",
                &Draft {
                    subject: "Entwurfstext".into(),
                    ..Draft::default()
                },
                5,
            )
            .unwrap();

        let list = cache.list(inbox, 0, 50).unwrap();
        assert_eq!(list.iter().map(|item| item.uid).collect::<Vec<_>>(), [2, 1]);
        assert_eq!(list[0].summary.subject, "Zweite Mail");
        assert_eq!(cache.folders("a1").unwrap()[0].unread, 1);
        assert_eq!(
            cache.body(inbox, 2).unwrap().unwrap().as_slice(),
            b"Subject: Zweite Mail\r\n\r\nGeheimer Inhalt"
        );
        drop(cache);

        let mut bytes = std::fs::read(dir.path().join(FILE)).unwrap();
        if let Ok(wal) = std::fs::read(dir.path().join(format!("{FILE}-wal"))) {
            bytes.extend(wal);
        }
        let text = String::from_utf8_lossy(&bytes);
        for secret in [
            "Vertraulich",
            "Zweite Mail",
            "Geheimer",
            "Entw",
            "anna@example.org",
            "Entwurfstext",
        ] {
            assert!(!text.contains(secret), "{secret} is readable in the store");
        }
    }

    #[test]
    fn a_store_of_another_key_is_moved_aside_never_deleted() {
        let dir = tempfile::tempdir().unwrap();
        let (mut cache, _) = MailCache::open(dir.path(), key(), 1).unwrap();
        cache
            .set_folders("a1", &[remote("INBOX", Some(Role::Inbox))])
            .unwrap();
        drop(cache);
        let other = SecretKey::from_slice(&[8u8; 32]).unwrap();
        let (cache, moved) = MailCache::open(dir.path(), other, 42).unwrap();
        let moved = moved.unwrap();
        assert!(moved.ends_with("mail-42.unreadable.sqlite"));
        assert!(moved.exists());
        assert!(cache.folders("a1").unwrap().is_empty());
    }

    #[test]
    fn sync_results_replace_flags_and_remove_mails() {
        let dir = tempfile::tempdir().unwrap();
        let (mut cache, _) = MailCache::open(dir.path(), key(), 1).unwrap();
        let inbox = cache.set_folders("a1", &[remote("INBOX", None)]).unwrap()[0].id;
        cache
            .apply(
                inbox,
                &update(9, vec![message(1, "a", false), message(2, "b", false)]),
            )
            .unwrap();
        let mut next = update(9, vec![message(3, "c", false)]);
        next.removed = vec![1];
        next.flags = vec![(2, flags::SEEN | flags::FLAGGED)];
        cache.apply(inbox, &next).unwrap();
        let state = cache.folder_state(inbox).unwrap();
        assert_eq!(state.uid_validity, 9);
        assert_eq!(state.known.len(), 2);
        assert_eq!(state.known[&2], flags::SEEN | flags::FLAGGED);

        // A new UIDVALIDITY makes every known UID worthless.
        let mut reset = update(10, vec![message(1, "neu", false)]);
        reset.reset = true;
        cache.apply(inbox, &reset).unwrap();
        let state = cache.folder_state(inbox).unwrap();
        assert_eq!(state.known.keys().copied().collect::<Vec<_>>(), [1]);
        assert_eq!(cache.item_of(inbox, 1).unwrap().summary.subject, "neu");
    }

    #[test]
    fn folders_gone_from_the_server_go_with_their_mails() {
        let dir = tempfile::tempdir().unwrap();
        let (mut cache, _) = MailCache::open(dir.path(), key(), 1).unwrap();
        let folders = cache
            .set_folders("a1", &[remote("INBOX", None), remote("Alt", None)])
            .unwrap();
        cache
            .apply(folders[1].id, &update(1, vec![message(1, "x", false)]))
            .unwrap();
        let folders = cache.set_folders("a1", &[remote("INBOX", None)]).unwrap();
        assert_eq!(folders.len(), 1);
        let count: i64 = cache
            .conn
            .query_row("SELECT COUNT(*) FROM messages", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn search_finds_sender_and_subject_and_drafts_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let (mut cache, _) = MailCache::open(dir.path(), key(), 1).unwrap();
        let inbox = cache.set_folders("a1", &[remote("INBOX", None)]).unwrap()[0].id;
        cache
            .apply(
                inbox,
                &update(
                    1,
                    vec![
                        message(1, "Rechnung März", false),
                        message(2, "Urlaub", false),
                    ],
                ),
            )
            .unwrap();
        let found = cache.search("a1", "anna rechnung", 10).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].uid, 1);
        assert!(cache.search("a2", "anna", 10).unwrap().is_empty());

        let draft = Draft {
            to: vec!["b@example.org".into()],
            subject: "Entwurf".into(),
            text: "Text".into(),
            ..Draft::default()
        };
        let id = cache.save_draft(None, "a1", &draft, 5).unwrap();
        let mut changed = draft.clone();
        changed.text = "Neuer Text".into();
        assert_eq!(cache.save_draft(Some(&id), "a1", &changed, 6).unwrap(), id);
        let drafts = cache.drafts("a1").unwrap();
        assert_eq!(drafts.len(), 1);
        assert_eq!(drafts[0].draft, changed);
        cache.delete_draft(&id).unwrap();
        assert!(cache.drafts("a1").unwrap().is_empty());
    }

    #[test]
    fn a_changed_entry_is_reported_not_shown() {
        let dir = tempfile::tempdir().unwrap();
        let (mut cache, _) = MailCache::open(dir.path(), key(), 1).unwrap();
        let inbox = cache.set_folders("a1", &[remote("INBOX", None)]).unwrap()[0].id;
        cache
            .apply(
                inbox,
                &update(1, vec![message(1, "a", false), message(2, "b", false)]),
            )
            .unwrap();
        // Swapping the sealed heads of two mails is noticed: each is bound to its UID.
        cache
            .conn
            .execute_batch(
                "UPDATE messages SET summary = (SELECT summary FROM messages WHERE uid = 2)
                 WHERE uid = 1",
            )
            .unwrap();
        assert!(cache.item_of(inbox, 1).is_err());
    }
}
