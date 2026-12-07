//! Mail (M26, docs/MAIL.md): accounts, fetching, reading, sending. Connections, parsing and the
//! encrypted store are `notiz_core::mail`; here it is decided who gets what when. Mail works only
//! while the vault is unlocked: the store's key and the passwords come from it, and locking the
//! vault closes the store and every connection ([`close`]).

use std::collections::HashMap;
use std::io::Read;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use notiz_core::CoreError;
use notiz_core::db::now_ms;
use notiz_core::mail::account::{AccountDraft, AccountView, MailAccount};
use notiz_core::mail::cache::{DraftItem, Folder, Item, MailCache};
use notiz_core::mail::compose::{self, Draft, FileToSend, MAX_ATTACHMENT_BYTES};
use notiz_core::mail::imap::{Imap, Role, flags};
use notiz_core::mail::parse::{self, MessageView};
use notiz_core::mail::tls::Trust;
use notiz_core::mail::{smtp, sync};
use notiz_core::{atomic, opening};
use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use super::enigma::with_unlocked;
use super::storage::failed;
use super::{CommandError, choose_file, invalid, with_workspace};
use crate::AppState;

/// Most lines of a folder's list per call.
const MAX_PAGE: u32 = 500;
const SEARCH_LIMIT: usize = 200;
/// Numbers the picked files; a token only ever names a file the user picked.
static PICKS: AtomicU64 = AtomicU64::new(1);

/// Store and connections of the unlocked vault.
#[derive(Default)]
pub struct MailState {
    inner: Mutex<Inner>,
}

#[derive(Default)]
struct Inner {
    /// The unlocking of the vault the store and connections belong to.
    serial: u64,
    /// The mail folder of the workspace they belong to.
    dir: Option<PathBuf>,
    cache: Option<Arc<Mutex<MailCache>>>,
    /// Logged-in connections not in use, per account.
    idle: HashMap<String, Imap>,
    /// Files picked for attaching, by token: the interface never names paths itself.
    picked: HashMap<String, PathBuf>,
}

/// Closes the store (its key is overwritten) and every connection. Called when the vault locks.
pub fn close(app: &AppHandle) {
    if let Some(state) = app.try_state::<MailState>()
        && let Ok(mut inner) = state.inner.lock()
    {
        *inner = Inner::default();
    }
}

fn unavailable() -> CommandError {
    failed("the mail state is unavailable")
}

/// What a command works with: the vault's unlocking, the account (with password) and the store.
struct Context {
    serial: u64,
    account: Option<MailAccount>,
    cache: Option<Arc<Mutex<MailCache>>>,
}

impl Context {
    fn cache(&self) -> Result<Arc<Mutex<MailCache>>, CommandError> {
        self.cache
            .clone()
            .ok_or_else(|| invalid("no mail account is set up"))
    }

    fn account(&self) -> Result<&MailAccount, CommandError> {
        self.account
            .as_ref()
            .ok_or_else(|| invalid("unknown mail account"))
    }
}

/// Opens the context for `account` (if given). `touch` counts it as use of the vault. Blocks
/// (the store may be opened): call through [`blocking`].
fn context(app: &AppHandle, account: Option<&str>, touch: bool) -> Result<Context, CommandError> {
    let unlocked = with_unlocked(app, touch, |session, serial| {
        let account = account.map(|id| session.mail_account(id)).transpose()?;
        Ok((serial, session.mail_key(), account))
    });
    let (serial, key, account) = match unlocked {
        Ok(found) => found,
        Err(error) => {
            if error.kind == "vaultLocked" {
                close(app);
            }
            return Err(error);
        }
    };
    let dir = with_workspace(&app.state::<AppState>(), |workspace| {
        Ok(workspace.mail_dir())
    })?;
    let state = app.state::<MailState>();
    let mut inner = state.inner.lock().map_err(|_| unavailable())?;
    if inner.serial != serial || inner.dir.as_ref() != Some(&dir) {
        *inner = Inner {
            serial,
            dir: Some(dir.clone()),
            ..Inner::default()
        };
    }
    if inner.cache.is_none()
        && let Some(key) = key
    {
        // A store of another vault is put aside by the core, never deleted.
        let (cache, _moved) = MailCache::open(&dir, key, now_ms())?;
        inner.cache = Some(Arc::new(Mutex::new(cache)));
    }
    Ok(Context {
        serial,
        account,
        cache: inner.cache.clone(),
    })
}

/// Runs blocking work (the vault, the store) off the async runtime.
async fn blocking<T: Send + 'static>(
    app: &AppHandle,
    action: impl FnOnce(&AppHandle) -> Result<T, CommandError> + Send + 'static,
) -> Result<T, CommandError> {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || action(&app))
        .await
        .map_err(|_| failed("background task failed"))?
}

async fn open_context(
    app: &AppHandle,
    account: Option<String>,
    touch: bool,
) -> Result<Context, CommandError> {
    blocking(app, move |app| context(app, account.as_deref(), touch)).await
}

/// Runs `action` on the store, off the async runtime.
async fn on_cache<T: Send + 'static>(
    cache: Arc<Mutex<MailCache>>,
    action: impl FnOnce(&mut MailCache) -> Result<T, CoreError> + Send + 'static,
) -> Result<T, CommandError> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut cache = cache.lock().map_err(|_| unavailable())?;
        Ok(action(&mut cache)?)
    })
    .await
    .map_err(|_| failed("background task failed"))?
}

/// The context of the account a stored folder belongs to, and the folder.
async fn folder_context(
    app: &AppHandle,
    folder: i64,
    touch: bool,
) -> Result<(Context, Folder), CommandError> {
    let found = open_context(app, None, touch).await?;
    let folder = on_cache(found.cache()?, move |cache| cache.folder(folder)).await?;
    let found = open_context(app, Some(folder.account.clone()), touch).await?;
    Ok((found, folder))
}

/// A logged-in connection for `account`: a kept one that still answers, or a new one.
async fn connection(
    app: &AppHandle,
    serial: u64,
    account: &MailAccount,
) -> Result<Imap, CommandError> {
    let kept = {
        let state = app.state::<MailState>();
        let mut inner = state.inner.lock().map_err(|_| unavailable())?;
        if inner.serial == serial {
            inner.idle.remove(&account.id)
        } else {
            None
        }
    };
    if let Some(mut imap) = kept
        && imap.noop().await.is_ok()
    {
        return Ok(imap);
    }
    Ok(Imap::connect(account, &Trust::System).await?)
}

/// Keeps a connection for the next command, unless it broke or the vault was locked meanwhile.
fn keep<T>(app: &AppHandle, serial: u64, account: &str, imap: Imap, result: &Result<T, CoreError>) {
    let broken = matches!(
        result,
        Err(error) if matches!(error.kind(), notiz_core::ErrorKind::MailConnect | notiz_core::ErrorKind::MailTls)
    );
    if broken {
        return;
    }
    let state = app.state::<MailState>();
    if let Ok(mut inner) = state.inner.lock()
        && inner.serial == serial
    {
        inner.idle.insert(account.to_owned(), imap);
    }
}

fn role_of(folders: &[Folder], role: Role) -> Option<&Folder> {
    folders.iter().find(|folder| folder.role == Some(role))
}

fn flag_bit(flag: &str) -> Result<u8, CommandError> {
    match flag {
        "seen" => Ok(flags::SEEN),
        "flagged" => Ok(flags::FLAGGED),
        "answered" => Ok(flags::ANSWERED),
        _ => Err(invalid("unknown flag")),
    }
}

/// The accounts, without passwords.
#[tauri::command]
pub async fn mail_accounts(app: AppHandle) -> Result<Vec<AccountView>, CommandError> {
    blocking(&app, |app| {
        with_unlocked(app, true, |session, _| Ok(session.mail_accounts()))
    })
    .await
}

/// Checks the account at both servers and saves it only if both accept it.
#[tauri::command]
pub async fn mail_save_account(
    app: AppHandle,
    draft: AccountDraft,
) -> Result<AccountView, CommandError> {
    let (account, serial) = blocking(&app, move |app| {
        with_unlocked(app, true, |session, serial| {
            Ok((session.mail_account_from_draft(&draft, now_ms())?, serial))
        })
    })
    .await?;
    let imap = Imap::connect(&account, &Trust::System).await?;
    imap.logout().await;
    smtp::check(&account, &Trust::System).await?;
    let view = account.view();
    let id = account.id.clone();
    blocking(&app, move |app| {
        with_unlocked(app, true, |session, now| {
            // The check takes a while: the account belongs to the vault it was begun in, not to
            // one unlocked in the meantime.
            if now != serial {
                return Err(CoreError::VaultLocked);
            }
            session.store_mail_account(account, now_ms())
        })
    })
    .await?;
    // Settings changed: a kept connection may still use the old ones.
    if let Ok(mut inner) = app.state::<MailState>().inner.lock() {
        inner.idle.remove(&id);
    }
    Ok(view)
}

/// Removes an account and what the store holds of it. The mails on the server stay.
#[tauri::command]
pub async fn mail_remove_account(app: AppHandle, id: String) -> Result<(), CommandError> {
    let found = open_context(&app, None, true).await?;
    let remove = id.clone();
    blocking(&app, move |app| {
        with_unlocked(app, true, |session, _| {
            session.remove_mail_account(&remove, now_ms())
        })
    })
    .await?;
    if let Ok(mut inner) = app.state::<MailState>().inner.lock() {
        inner.idle.remove(&id);
    }
    if let Some(cache) = found.cache {
        on_cache(cache, move |cache| cache.remove_account(&id)).await?;
    }
    Ok(())
}

/// The folders of an account as the store knows them (no connection).
#[tauri::command]
pub async fn mail_folders(app: AppHandle, account: String) -> Result<Vec<Folder>, CommandError> {
    let found = open_context(&app, Some(account.clone()), true).await?;
    let Some(cache) = found.cache else {
        return Ok(Vec::new());
    };
    on_cache(cache, move |cache| cache.folders(&account)).await
}

/// Matches the account's folder list and the folders `folders` (none: the inbox) with the
/// server. In the `background`, it does not count as use of the vault. Returns the folders.
#[tauri::command]
pub async fn mail_sync(
    app: AppHandle,
    account: String,
    folders: Vec<i64>,
    background: bool,
) -> Result<Vec<Folder>, CommandError> {
    let found = open_context(&app, Some(account.clone()), !background).await?;
    let cache = found.cache()?;
    let mail_account = found.account()?;
    let mut imap = connection(&app, found.serial, mail_account).await?;
    let result = sync_folders(&mut imap, &cache, &account, folders).await;
    keep(&app, found.serial, &account, imap, &result);
    Ok(result?)
}

async fn sync_folders(
    imap: &mut Imap,
    cache: &Arc<Mutex<MailCache>>,
    account: &str,
    wanted: Vec<i64>,
) -> Result<Vec<Folder>, CoreError> {
    let remote = imap.folders().await?;
    let owner = account.to_owned();
    let known = on_cache_core(cache.clone(), move |cache| {
        cache.set_folders(&owner, &remote)
    })
    .await?;
    let mut chosen: Vec<&Folder> = known
        .iter()
        .filter(|folder| wanted.contains(&folder.id) && folder.selectable)
        .collect();
    if let Some(inbox) = role_of(&known, Role::Inbox)
        && !chosen.iter().any(|folder| folder.id == inbox.id)
    {
        chosen.push(inbox);
    }
    for folder in chosen {
        let id = folder.id;
        let state = on_cache_core(cache.clone(), move |cache| cache.folder_state(id)).await?;
        let update = sync::fetch(imap, &folder.name, &state).await?;
        on_cache_core(cache.clone(), move |cache| cache.apply(id, &update)).await?;
    }
    let owner = account.to_owned();
    on_cache_core(cache.clone(), move |cache| cache.folders(&owner)).await
}

/// [`on_cache`] for code that works with core errors.
async fn on_cache_core<T: Send + 'static>(
    cache: Arc<Mutex<MailCache>>,
    action: impl FnOnce(&mut MailCache) -> Result<T, CoreError> + Send + 'static,
) -> Result<T, CoreError> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut cache = cache
            .lock()
            .map_err(|_| CoreError::Io(std::io::Error::other("the mail store is unavailable")))?;
        action(&mut cache)
    })
    .await
    .map_err(|_| CoreError::Io(std::io::Error::other("background task failed")))?
}

/// A page of a folder's list, newest first.
#[tauri::command]
pub async fn mail_list(
    app: AppHandle,
    folder: i64,
    offset: u32,
    limit: u32,
) -> Result<Vec<Item>, CommandError> {
    let found = open_context(&app, None, true).await?;
    let Some(cache) = found.cache else {
        return Ok(Vec::new());
    };
    on_cache(cache, move |cache| {
        cache.list(folder, offset, limit.min(MAX_PAGE))
    })
    .await
}

/// Mails of an account whose subject, sender or recipients hold every word of `query`.
#[tauri::command]
pub async fn mail_search(
    app: AppHandle,
    account: String,
    query: String,
) -> Result<Vec<Item>, CommandError> {
    let found = open_context(&app, None, true).await?;
    let Some(cache) = found.cache else {
        return Ok(Vec::new());
    };
    on_cache(cache, move |cache| {
        cache.search(&account, &query, SEARCH_LIMIT)
    })
    .await
}

/// The raw mail from the store, fetched from the server the first time.
async fn raw_mail(
    app: &AppHandle,
    found: &Context,
    folder: &Folder,
    uid: u32,
) -> Result<zeroize::Zeroizing<Vec<u8>>, CommandError> {
    let cache = found.cache()?;
    let id = folder.id;
    if let Some(raw) = on_cache(cache.clone(), move |cache| cache.body(id, uid)).await? {
        return Ok(raw);
    }
    let account = found.account()?;
    let mut imap = connection(app, found.serial, account).await?;
    let result = imap.message(&folder.name, uid).await;
    keep(app, found.serial, &account.id, imap, &result);
    let raw = zeroize::Zeroizing::new(result?);
    let stored = raw.clone();
    on_cache(cache, move |cache| cache.store_body(id, uid, &stored)).await?;
    Ok(raw)
}

/// One mail for reading, its HTML cleaned. With `mark_seen` it counts as read.
#[tauri::command]
pub async fn mail_message(
    app: AppHandle,
    folder: i64,
    uid: u32,
    mark_seen: bool,
) -> Result<MessageView, CommandError> {
    let (found, folder) = folder_context(&app, folder, true).await?;
    let raw = raw_mail(&app, &found, &folder, uid).await?;
    let view = parse::view(&raw)?;
    if mark_seen {
        let id = folder.id;
        let item = on_cache(found.cache()?, move |cache| cache.item_of(id, uid)).await?;
        if item.flags & flags::SEEN == 0 {
            // Reading works even if the server does not take the flag now; the next sync tells.
            let _ = set_flags(&app, &found, &folder, vec![uid], flags::SEEN, true).await;
        }
    }
    Ok(view)
}

async fn set_flags(
    app: &AppHandle,
    found: &Context,
    folder: &Folder,
    uids: Vec<u32>,
    bit: u8,
    on: bool,
) -> Result<(), CommandError> {
    let account = found.account()?;
    let mut imap = connection(app, found.serial, account).await?;
    let result = imap.set_flag(&folder.name, &uids, bit, on).await;
    keep(app, found.serial, &account.id, imap, &result);
    result?;
    let id = folder.id;
    on_cache(found.cache()?, move |cache| {
        cache.set_flag(id, &uids, bit, on)
    })
    .await
}

/// Sets or clears a flag ("seen", "flagged", "answered") on the server and in the store.
#[tauri::command]
pub async fn mail_set_flag(
    app: AppHandle,
    folder: i64,
    uids: Vec<u32>,
    flag: String,
    on: bool,
) -> Result<(), CommandError> {
    let bit = flag_bit(&flag)?;
    let (found, folder) = folder_context(&app, folder, true).await?;
    set_flags(&app, &found, &folder, uids, bit, on).await
}

async fn move_mails(
    app: &AppHandle,
    found: &Context,
    folder: &Folder,
    uids: Vec<u32>,
    target: &Folder,
) -> Result<(), CommandError> {
    if target.account != folder.account || !target.selectable || target.id == folder.id {
        return Err(invalid(
            "mails can only move to another folder of the same account",
        ));
    }
    let account = found.account()?;
    let mut imap = connection(app, found.serial, account).await?;
    let result = imap.move_to(&folder.name, &uids, &target.name).await;
    keep(app, found.serial, &account.id, imap, &result);
    result?;
    let id = folder.id;
    on_cache(found.cache()?, move |cache| cache.remove(id, &uids)).await
}

/// Moves mails into another folder of the same account.
#[tauri::command]
pub async fn mail_move(
    app: AppHandle,
    folder: i64,
    uids: Vec<u32>,
    target: i64,
) -> Result<(), CommandError> {
    let (found, folder) = folder_context(&app, folder, true).await?;
    let target = on_cache(found.cache()?, move |cache| cache.folder(target)).await?;
    move_mails(&app, &found, &folder, uids, &target).await
}

/// Deleting moves mails into the account's trash; mails in the trash go only with
/// [`mail_delete_forever`].
#[tauri::command]
pub async fn mail_delete(app: AppHandle, folder: i64, uids: Vec<u32>) -> Result<(), CommandError> {
    let (found, folder) = folder_context(&app, folder, true).await?;
    if folder.role == Some(Role::Trash) {
        return Err(invalid("mails in the trash are only deleted for good"));
    }
    let owner = folder.account.clone();
    let folders = on_cache(found.cache()?, move |cache| cache.folders(&owner)).await?;
    let trash = role_of(&folders, Role::Trash)
        .cloned()
        .ok_or_else(|| CommandError {
            kind: "mailNoTrash",
            message: "the account has no trash folder".into(),
        })?;
    move_mails(&app, &found, &folder, uids, &trash).await
}

/// Deletes mails in the trash for good; the interface has asked before.
#[tauri::command]
pub async fn mail_delete_forever(
    app: AppHandle,
    folder: i64,
    uids: Vec<u32>,
) -> Result<(), CommandError> {
    let (found, folder) = folder_context(&app, folder, true).await?;
    if folder.role != Some(Role::Trash) {
        return Err(invalid("only mails in the trash are deleted for good"));
    }
    let account = found.account()?;
    let mut imap = connection(&app, found.serial, account).await?;
    let result = imap.delete_forever(&folder.name, &uids).await;
    keep(&app, found.serial, &account.id, imap, &result);
    result?;
    let id = folder.id;
    on_cache(found.cache()?, move |cache| cache.remove(id, &uids)).await
}

/// Keeps 500 more mails of the folder and fetches them; returns the folders of the account.
#[tauri::command]
pub async fn mail_load_older(app: AppHandle, folder: i64) -> Result<Vec<Folder>, CommandError> {
    let (found, folder) = folder_context(&app, folder, true).await?;
    let id = folder.id;
    on_cache(found.cache()?, move |cache| cache.load_older(id)).await?;
    let account = found.account()?;
    let mut imap = connection(&app, found.serial, account).await?;
    let result = sync_folders(&mut imap, &found.cache()?, &account.id, vec![id]).await;
    keep(&app, found.serial, &account.id, imap, &result);
    Ok(result?)
}

/// Saves an attachment where the user picks; `None` if cancelled.
#[tauri::command]
pub async fn mail_save_attachment(
    app: AppHandle,
    folder: i64,
    uid: u32,
    index: usize,
) -> Result<Option<String>, CommandError> {
    let (found, folder) = folder_context(&app, folder, true).await?;
    let raw = raw_mail(&app, &found, &folder, uid).await?;
    let (name, bytes) = parse::attachment(&raw, index)?;
    drop(raw);
    let Some(target) = choose_file(&app, move |app| {
        app.dialog().file().set_file_name(name).blocking_save_file()
    })
    .await?
    else {
        return Ok(None);
    };
    blocking(&app, move |_| {
        atomic::write(&target, &bytes)?;
        Ok(Some(target.display().to_string()))
    })
    .await
}

/// Opens an attachment with the system's app through a read-only copy (D-65). Files that run
/// programs are never opened, only saved.
#[tauri::command]
pub async fn mail_open_attachment(
    app: AppHandle,
    folder: i64,
    uid: u32,
    index: usize,
) -> Result<(), CommandError> {
    let (found, folder) = folder_context(&app, folder, true).await?;
    let raw = raw_mail(&app, &found, &folder, uid).await?;
    let (name, bytes) = parse::attachment(&raw, index)?;
    drop(raw);
    if opening::is_risky(&name) {
        return Err(unsafe_type());
    }
    let opened = app
        .state::<AppState>()
        .paths
        .as_ref()
        .map(|paths| paths.opened())
        .ok_or_else(|| failed("no folder for opened attachments"))?;
    let copy = blocking(&app, move |_| {
        Ok(opening::prepare_copy_of_bytes(&bytes, &name, &opened)?)
    })
    .await?;
    let shown = copy
        .file_name()
        .map(|name| name.to_string_lossy().into_owned());
    // Checked again on the copy: cleaning the name must not turn it into a program.
    if shown.as_deref().is_none_or(opening::is_risky) {
        return Err(unsafe_type());
    }
    app.opener()
        .open_path(copy.to_string_lossy(), None::<&str>)
        .map_err(|error| failed(error.to_string()))
}

fn unsafe_type() -> CommandError {
    CommandError {
        kind: "unsafeType",
        message: "files of this type can run programs; they can only be saved".into(),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedFile {
    token: String,
    name: String,
    size: u64,
}

/// Lets the user pick files to attach; the interface gets tokens, not paths.
#[tauri::command]
pub async fn mail_pick_files(app: AppHandle) -> Result<Vec<PickedFile>, CommandError> {
    let picked = tauri::async_runtime::spawn_blocking({
        let app = app.clone();
        move || app.dialog().file().blocking_pick_files()
    })
    .await
    .map_err(|_| failed("background task failed"))?
    .unwrap_or_default();
    let mut files = Vec::new();
    let state = app.state::<MailState>();
    let mut inner = state.inner.lock().map_err(|_| unavailable())?;
    for file in picked {
        let Ok(path) = file.into_path() else {
            continue;
        };
        let size = std::fs::metadata(&path).map_err(CoreError::from)?.len();
        let token = format!("file-{}", PICKS.fetch_add(1, Ordering::SeqCst));
        let name = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        inner.picked.insert(token.clone(), path);
        files.push(PickedFile { token, name, size });
    }
    Ok(files)
}

fn read_picked(app: &AppHandle, tokens: &[String]) -> Result<Vec<FileToSend>, CommandError> {
    let paths: Vec<PathBuf> = {
        let state = app.state::<MailState>();
        let inner = state.inner.lock().map_err(|_| unavailable())?;
        tokens
            .iter()
            .map(|token| {
                inner
                    .picked
                    .get(token)
                    .cloned()
                    .ok_or_else(|| invalid("an attachment is no longer available"))
            })
            .collect::<Result<_, _>>()?
    };
    let too_large = || -> CommandError {
        CoreError::Mail {
            failure: notiz_core::mail::MailFailure::TooLarge,
            message: "the attachments are larger than 25 MB together".into(),
        }
        .into()
    };
    let mut left = MAX_ATTACHMENT_BYTES as u64;
    let mut files = Vec::new();
    for path in paths {
        // Read with a limit: the file may have grown since it was picked.
        let mut bytes = Vec::new();
        std::fs::File::open(&path)
            .and_then(|file| file.take(left + 1).read_to_end(&mut bytes))
            .map_err(CoreError::from)?;
        left = left.checked_sub(bytes.len() as u64).ok_or_else(too_large)?;
        let name = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        files.push(FileToSend {
            mime: mime_of(&name).to_owned(),
            bytes,
            name,
        });
    }
    Ok(files)
}

/// The type of an attachment from its ending; unknown types go as plain bytes.
fn mime_of(name: &str) -> &'static str {
    let ending = name
        .rsplit_once('.')
        .map(|(_, ending)| ending.to_ascii_lowercase())
        .unwrap_or_default();
    match ending.as_str() {
        "pdf" => "application/pdf",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "txt" => "text/plain",
        "csv" => "text/csv",
        "zip" => "application/zip",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        _ => "application/octet-stream",
    }
}

/// Google keeps a copy of every mail sent over its SMTP server itself; a second copy would show
/// the mail twice in "Sent".
fn server_keeps_sent(account: &MailAccount) -> bool {
    let host = account.smtp.host.to_ascii_lowercase();
    host == "smtp.gmail.com" || host.ends_with(".googlemail.com")
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sent {
    /// A copy is in the "Sent" folder (by the server or by the app).
    saved_copy: bool,
}

/// Sends a mail. Afterwards a copy goes to "Sent" and the draft `draft_id` is removed; neither
/// makes the sending count as failed.
#[tauri::command]
pub async fn mail_send(
    app: AppHandle,
    account: String,
    draft: Draft,
    files: Vec<String>,
    draft_id: Option<String>,
) -> Result<Sent, CommandError> {
    let found = open_context(&app, Some(account.clone()), true).await?;
    let mail_account = found.account()?;
    let attachments = {
        let tokens = files.clone();
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || read_picked(&app, &tokens))
            .await
            .map_err(|_| failed("background task failed"))??
    };
    let built = compose::build(mail_account, &draft, &attachments, now_ms())?;
    drop(attachments);
    smtp::send(mail_account, &Trust::System, &built.envelope, &built.wire).await?;

    // Sent. Nothing below may report the mail as not sent.
    if let Ok(mut inner) = app.state::<MailState>().inner.lock() {
        for token in &files {
            inner.picked.remove(token);
        }
    }
    let mut saved_copy = server_keeps_sent(mail_account);
    let Ok(cache) = found.cache() else {
        return Ok(Sent { saved_copy });
    };
    if let Some(id) = draft_id {
        let _ = on_cache(cache.clone(), move |cache| cache.delete_draft(&id)).await;
    }
    if !saved_copy {
        let owner = account.clone();
        let folders = on_cache(cache, move |cache| cache.folders(&owner))
            .await
            .unwrap_or_default();
        if let Some(sent) = role_of(&folders, Role::Sent)
            && let Ok(mut imap) = connection(&app, found.serial, mail_account).await
        {
            let result = imap.append(&sent.name, true, &built.copy).await;
            saved_copy = result.is_ok();
            keep(&app, found.serial, &account, imap, &result);
        }
    }
    Ok(Sent { saved_copy })
}

/// Saves a draft (a new one without `id`); returns its id.
#[tauri::command]
pub async fn mail_save_draft(
    app: AppHandle,
    id: Option<String>,
    account: String,
    draft: Draft,
) -> Result<String, CommandError> {
    let found = open_context(&app, Some(account.clone()), true).await?;
    on_cache(found.cache()?, move |cache| {
        cache.save_draft(id.as_deref(), &account, &draft, now_ms())
    })
    .await
}

#[tauri::command]
pub async fn mail_drafts(app: AppHandle, account: String) -> Result<Vec<DraftItem>, CommandError> {
    let found = open_context(&app, None, true).await?;
    let Some(cache) = found.cache else {
        return Ok(Vec::new());
    };
    on_cache(cache, move |cache| cache.drafts(&account)).await
}

/// Removes a draft; the interface has asked before.
#[tauri::command]
pub async fn mail_delete_draft(app: AppHandle, id: String) -> Result<(), CommandError> {
    let found = open_context(&app, None, true).await?;
    on_cache(found.cache()?, move |cache| cache.delete_draft(&id)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_flags_are_set_and_types_come_from_the_ending() {
        assert_eq!(flag_bit("seen").ok(), Some(flags::SEEN));
        assert!(flag_bit("deleted").is_err());
        assert_eq!(mime_of("Bericht.PDF"), "application/pdf");
        assert_eq!(mime_of("ohne-endung"), "application/octet-stream");
    }
}
