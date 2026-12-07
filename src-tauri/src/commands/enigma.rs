//! ENIGMA, the password vault (M23, docs/ENIGMA.md): commands, the idle lock, the wait after
//! wrong passwords and the clipboard. The vault itself – encryption, file, entries – is
//! `notiz_core::enigma`; here nothing is decided about secrets beyond who gets them when.

use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use notiz_core::CoreError;
use notiz_core::db::now_ms;
use notiz_core::enigma::model::EntryDraft;
use notiz_core::enigma::session::entries_of;
use notiz_core::enigma::totp::Code;
use notiz_core::enigma::{
    EntryDetail, EntrySummary, GeneratorOptions, KdfParams, MergeCount, Session, VaultSettings,
    VaultStore, generator, store, strength,
};
use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use zeroize::Zeroizing;

use super::storage::{failed, second_backup_root};
use super::{CommandError, choose_file, invalid, with_workspace};
use crate::AppState;

/// Wrong master passwords that cost nothing; from the next one on, waiting grows.
const FREE_ATTEMPTS: u32 = 2;
const LONGEST_WAIT: Duration = Duration::from_secs(60);
const FILE_EXTENSION: &str = "enigma";
/// Largest CSV file taken in; a browser's export of thousands of passwords stays far below.
const MAX_CSV_BYTES: u64 = 64 * 1024 * 1024;

/// Reads a file the user picked, unless it is larger than `limit` – a wrong pick must not
/// fill the memory.
fn read_picked(path: &std::path::Path, limit: u64) -> Result<Zeroizing<Vec<u8>>, CommandError> {
    let size = std::fs::metadata(path).map_err(CoreError::from)?.len();
    if size > limit {
        return Err(CoreError::Vault(format!("the file is too large ({size} bytes)")).into());
    }
    Ok(Zeroizing::new(
        std::fs::read(path).map_err(CoreError::from)?,
    ))
}

/// How often the idle time is looked at when nothing else does.
const IDLE_CHECK: Duration = Duration::from_secs(2);

/// Counts unlockings, so mail can tell whether the vault it took its key from is still the same.
static UNLOCKINGS: AtomicU64 = AtomicU64::new(0);

struct Open {
    /// The vault file this session belongs to: another workspace means locked.
    dir: PathBuf,
    /// Which unlocking this is (see [`UNLOCKINGS`]).
    serial: u64,
    session: Session,
    last_used: Instant,
    /// The same moment on the wall clock: the steady clock stands still while the computer
    /// sleeps on some systems, and a vault must not stay open across a closed lid.
    last_used_wall: SystemTime,
}

impl Open {
    fn new(dir: PathBuf, session: Session) -> Self {
        Open {
            dir,
            serial: UNLOCKINGS.fetch_add(1, Ordering::SeqCst) + 1,
            session,
            last_used: Instant::now(),
            last_used_wall: SystemTime::now(),
        }
    }

    fn touch(&mut self) {
        self.last_used = Instant::now();
        self.last_used_wall = SystemTime::now();
    }

    /// Time without use: whichever of the two clocks shows more.
    fn idle(&self) -> Duration {
        let wall = self.last_used_wall.elapsed().unwrap_or(Duration::ZERO);
        self.last_used.elapsed().max(wall)
    }

    fn idle_limit(&self) -> Duration {
        Duration::from_secs(u64::from(self.session.settings().auto_lock_minutes) * 60)
    }

    fn expired(&self) -> bool {
        self.idle() >= self.idle_limit()
    }
}

/// The vault of the running app: unlocked or not.
#[derive(Default)]
pub struct VaultState {
    open: Mutex<Option<Open>>,
    attempts: Mutex<Attempts>,
    clipboard: Mutex<Clipboard>,
    /// A vault file picked for importing, waiting for its master password.
    pending_import: Mutex<Option<PathBuf>>,
}

#[derive(Default)]
struct Attempts {
    failed: u32,
    blocked_until: Option<Instant>,
}

impl Attempts {
    fn wait(&self) -> Duration {
        self.blocked_until.map_or(Duration::ZERO, |until| {
            until.saturating_duration_since(Instant::now())
        })
    }

    fn note_failure(&mut self) {
        self.failed += 1;
        if self.failed > FREE_ATTEMPTS {
            let seconds = 1u64 << (self.failed - FREE_ATTEMPTS).min(6);
            self.blocked_until =
                Some(Instant::now() + Duration::from_secs(seconds).min(LONGEST_WAIT));
        }
    }
}

#[derive(Default)]
struct Clipboard {
    /// Kept for the app's lifetime: on Linux the content lives only as long as its owner.
    board: Option<arboard::Clipboard>,
    /// What ENIGMA put there last, to clear only that.
    secret: Option<Zeroizing<String>>,
    /// Counts the copies, so an older timer never clears a newer secret early.
    copies: Arc<AtomicU64>,
}

impl Clipboard {
    fn board(&mut self) -> Result<&mut arboard::Clipboard, CommandError> {
        if self.board.is_none() {
            self.board = Some(arboard::Clipboard::new().map_err(clipboard_error)?);
        }
        self.board
            .as_mut()
            .ok_or_else(|| failed("the clipboard is not available"))
    }

    /// Puts `text` into the clipboard and asks the system to keep it out of clipboard histories.
    fn put(&mut self, text: &str) -> Result<(), CommandError> {
        let board = self.board()?;
        #[cfg(target_os = "macos")]
        let set = {
            use arboard::SetExtApple;
            board.set().exclude_from_history()
        };
        #[cfg(windows)]
        let set = {
            use arboard::SetExtWindows;
            board
                .set()
                .exclude_from_history()
                .exclude_from_cloud()
                .exclude_from_monitoring()
        };
        #[cfg(all(unix, not(target_os = "macos")))]
        let set = {
            use arboard::SetExtLinux;
            board.set().exclude_from_history()
        };
        set.text(text.to_owned()).map_err(clipboard_error)
    }

    /// Clears the clipboard if ENIGMA's secret is still in it.
    fn clear_own(&mut self) {
        let Some(secret) = self.secret.take() else {
            return;
        };
        if let Ok(board) = self.board()
            && board.get_text().is_ok_and(|current| current == *secret)
        {
            let _ = board.clear();
        }
    }
}

fn clipboard_error(error: arboard::Error) -> CommandError {
    failed(format!("the clipboard is not available: {error}"))
}

/// Locks the vault once its idle time is over, whether or not the interface asks for anything:
/// key and entries do not stay in memory behind a window nobody looks at.
pub fn start_idle_watch(app: AppHandle) {
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(IDLE_CHECK);
            let Some(state) = app.try_state::<VaultState>() else {
                continue;
            };
            let expired = match state.open.lock() {
                Ok(mut open) if open.as_ref().is_some_and(Open::expired) => {
                    *open = None;
                    true
                }
                _ => false,
            };
            if expired {
                super::mail::close(&app);
            }
        }
    });
}

/// Clears a copied secret when the app quits.
pub fn clear_clipboard(app: &AppHandle) {
    if let Some(state) = app.try_state::<VaultState>()
        && let Ok(mut clipboard) = state.clipboard.lock()
    {
        clipboard.clear_own();
    }
}

fn unavailable() -> CommandError {
    failed("the vault state is unavailable")
}

/// The vault of the open workspace.
fn store(app: &AppHandle) -> Result<VaultStore, CommandError> {
    with_workspace(&app.state::<AppState>(), |workspace| Ok(workspace.vault()))
}

fn unix_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_secs())
}

impl VaultState {
    /// Locks if the vault was not used for its idle time or belongs to another workspace, and
    /// returns what is still open.
    fn current<'a>(guard: &'a mut Option<Open>, store: &VaultStore) -> Option<&'a mut Open> {
        let expired = guard
            .as_ref()
            .is_some_and(|open| open.dir != store.path() || open.expired());
        if expired {
            // Dropping the session overwrites its key and entries.
            *guard = None;
        }
        guard.as_mut()
    }
}

/// Runs `action` with the unlocked vault and counts it as use. `VaultLocked` if it is not open.
fn with_session<T>(
    app: &AppHandle,
    action: impl FnOnce(&mut Session) -> Result<T, CoreError>,
) -> Result<T, CommandError> {
    with_unlocked(app, true, |session, _| action(session))
}

/// Runs `action` with the unlocked vault and the serial number of this unlocking; counts as use
/// only with `touch` (fetching mail in the background must not keep the vault open).
pub(super) fn with_unlocked<T>(
    app: &AppHandle,
    touch: bool,
    action: impl FnOnce(&mut Session, u64) -> Result<T, CoreError>,
) -> Result<T, CommandError> {
    let store = store(app)?;
    let state = app.state::<VaultState>();
    let mut guard = state.open.lock().map_err(|_| unavailable())?;
    let open = VaultState::current(&mut guard, &store).ok_or(CoreError::VaultLocked)?;
    if touch {
        open.touch();
    }
    Ok(action(&mut open.session, open.serial)?)
}

/// Storage and key derivation block; they run off the async runtime.
async fn blocking<T: Send + 'static>(
    app: AppHandle,
    action: impl FnOnce(&AppHandle) -> Result<T, CommandError> + Send + 'static,
) -> Result<T, CommandError> {
    tauri::async_runtime::spawn_blocking(move || action(&app))
        .await
        .map_err(|_| failed("background task failed"))?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultStatus {
    /// A vault file is there (readable or not).
    exists: bool,
    unlocked: bool,
    settings: Option<VaultSettings>,
    /// Seconds until the vault locks itself if it is not used.
    locks_in_seconds: Option<u64>,
    /// Seconds to wait before the next master password is taken (after wrong ones).
    wait_seconds: u64,
}

fn status(app: &AppHandle) -> Result<VaultStatus, CommandError> {
    let store = store(app)?;
    let state = app.state::<VaultState>();
    let mut guard = state.open.lock().map_err(|_| unavailable())?;
    let open = VaultState::current(&mut guard, &store);
    let wait_seconds = state
        .attempts
        .lock()
        .map_err(|_| unavailable())?
        .wait()
        .as_secs_f64()
        .ceil() as u64;
    Ok(VaultStatus {
        exists: store.exists(),
        unlocked: open.is_some(),
        settings: open.as_ref().map(|open| open.session.settings()),
        locks_in_seconds: open
            .as_ref()
            .map(|open| open.idle_limit().saturating_sub(open.idle()).as_secs()),
        wait_seconds,
    })
}

/// Whether there is a vault, whether it is unlocked and when it locks. Does not count as use.
#[tauri::command]
pub fn enigma_status(app: AppHandle) -> Result<VaultStatus, CommandError> {
    status(&app)
}

/// The user is active in the ENIGMA area: the idle time starts again.
#[tauri::command]
pub fn enigma_touch(app: AppHandle) -> Result<(), CommandError> {
    match with_session(&app, |_| Ok(())) {
        Ok(()) => Ok(()),
        // Locked meanwhile: the next status says so.
        Err(error) if error.kind == "vaultLocked" => Ok(()),
        Err(error) => Err(error),
    }
}

fn open_session(app: &AppHandle, session: Session) -> Result<VaultStatus, CommandError> {
    let store = store(app)?;
    let state = app.state::<VaultState>();
    *state.open.lock().map_err(|_| unavailable())? = Some(Open::new(store.path(), session));
    status(app)
}

/// Makes a new vault with this master password and leaves it unlocked.
#[tauri::command]
pub async fn enigma_create(app: AppHandle, password: String) -> Result<VaultStatus, CommandError> {
    let password = Zeroizing::new(password);
    blocking(app, move |app| {
        let session = Session::create(&store(app)?, &password, KdfParams::STANDARD, now_ms())?;
        open_session(app, session)
    })
    .await
}

/// Runs something that checks a master password. After a few wrong ones the next is only taken
/// after a wait that grows – for unlocking and for changing the password alike.
fn guessing_slowed<T>(
    app: &AppHandle,
    check: impl FnOnce() -> Result<T, CommandError>,
) -> Result<T, CommandError> {
    let state = app.state::<VaultState>();
    let wait = state.attempts.lock().map_err(|_| unavailable())?.wait();
    if !wait.is_zero() {
        return Err(CommandError {
            kind: "vaultWait",
            message: format!("wait {} seconds before the next try", wait.as_secs() + 1),
        });
    }
    let result = check();
    let mut attempts = state.attempts.lock().map_err(|_| unavailable())?;
    match &result {
        Ok(_) => *attempts = Attempts::default(),
        Err(error) if error.kind == "wrongPassword" => attempts.note_failure(),
        Err(_) => {}
    }
    result
}

/// Unlocks the vault. After a few wrong passwords the next one is only taken after a wait.
#[tauri::command]
pub async fn enigma_unlock(app: AppHandle, password: String) -> Result<VaultStatus, CommandError> {
    let password = Zeroizing::new(password);
    blocking(app, move |app| {
        let session = guessing_slowed(app, || Ok(Session::unlock(&store(app)?, &password)?))?;
        open_session(app, session)
    })
    .await
}

/// Locks the vault: key and entries are overwritten in memory.
#[tauri::command]
pub fn enigma_lock(app: AppHandle) -> Result<(), CommandError> {
    let state = app.state::<VaultState>();
    *state.open.lock().map_err(|_| unavailable())? = None;
    *state.pending_import.lock().map_err(|_| unavailable())? = None;
    super::mail::close(&app);
    Ok(())
}

/// All entries for the list (nothing secret), those in the trash included.
#[tauri::command]
pub fn enigma_entries(app: AppHandle) -> Result<Vec<EntrySummary>, CommandError> {
    with_session(&app, |session| Ok(session.summaries()))
}

#[tauri::command]
pub fn enigma_entry(app: AppHandle, id: String) -> Result<EntryDetail, CommandError> {
    with_session(&app, |session| session.detail(&id))
}

/// The password of an entry for showing or editing it; `old` picks an earlier one (0 = newest).
#[tauri::command]
pub fn enigma_reveal(
    app: AppHandle,
    id: String,
    old: Option<usize>,
) -> Result<String, CommandError> {
    with_session(&app, |session| {
        let password = match old {
            Some(index) => session.old_password(&id, index)?,
            None => session.password(&id)?,
        };
        Ok(password.to_string())
    })
}

#[tauri::command]
pub async fn enigma_save_entry(app: AppHandle, draft: EntryDraft) -> Result<String, CommandError> {
    blocking(app, move |app| {
        with_session(app, |session| session.save_entry(&draft, now_ms()))
    })
    .await
}

/// Moves entries into the vault's trash or back.
#[tauri::command]
pub async fn enigma_trash(
    app: AppHandle,
    ids: Vec<String>,
    trashed: bool,
) -> Result<(), CommandError> {
    blocking(app, move |app| {
        with_session(app, |session| session.set_trashed(&ids, trashed, now_ms()))
    })
    .await
}

/// Removes entries in the trash for good; the interface has asked before.
#[tauri::command]
pub async fn enigma_purge(app: AppHandle, ids: Vec<String>) -> Result<usize, CommandError> {
    blocking(app, move |app| {
        with_session(app, |session| session.purge(&ids, now_ms()))
    })
    .await
}

#[tauri::command]
pub fn enigma_totp(app: AppHandle, id: String) -> Result<Code, CommandError> {
    with_session(&app, |session| session.totp(&id, unix_seconds()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Copied {
    /// Seconds after which the clipboard is cleared again; `None` for what is not secret.
    clears_in_seconds: Option<u32>,
}

/// Copies a field of an entry straight into the clipboard – the secret never passes through the
/// interface. Passwords and codes are cleared again after the vault's clipboard time, unless
/// something else was copied meanwhile.
#[tauri::command]
pub fn enigma_copy(app: AppHandle, id: String, field: String) -> Result<Copied, CommandError> {
    let (text, seconds) = with_session(&app, |session| {
        let seconds = session.settings().clipboard_seconds;
        Ok(match field.as_str() {
            "password" => (session.password(&id)?, Some(seconds)),
            "totp" => (
                Zeroizing::new(session.totp(&id, unix_seconds())?.code),
                Some(seconds),
            ),
            "username" => (Zeroizing::new(session.username(&id)?), None),
            _ => return Err(CoreError::Vault("unknown field".into())),
        })
    })?;
    let state = app.state::<VaultState>();
    let mut clipboard = state.clipboard.lock().map_err(|_| unavailable())?;
    clipboard.put(&text)?;
    let copy = clipboard.copies.fetch_add(1, Ordering::SeqCst) + 1;
    clipboard.secret = seconds.map(|_| text);
    if let Some(seconds) = seconds {
        let copies = Arc::clone(&clipboard.copies);
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(u64::from(seconds)));
            if copies.load(Ordering::SeqCst) == copy {
                clear_clipboard(&app);
            }
        });
    }
    Ok(Copied {
        clears_in_seconds: seconds,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Generated {
    password: String,
    strength: u8,
}

/// A random password for the entry being edited. Needs no unlocked vault.
#[tauri::command]
pub fn enigma_generate(options: GeneratorOptions) -> Result<Generated, CommandError> {
    let password = generator::generate(&options)?;
    Ok(Generated {
        strength: strength::score(&password),
        password: password.to_string(),
    })
}

/// How hard a password is to guess, 0 (very weak) to 4 (very strong) – a careful estimate.
#[tauri::command]
pub fn enigma_strength(password: String) -> u8 {
    strength::score(&Zeroizing::new(password))
}

#[tauri::command]
pub async fn enigma_set_settings(
    app: AppHandle,
    settings: VaultSettings,
) -> Result<VaultStatus, CommandError> {
    blocking(app, move |app| {
        with_session(app, |session| session.set_settings(settings, now_ms()))?;
        status(app)
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PasswordChanged {
    /// Copies of the vault in the backups that were removed (they open with the old password).
    removed_backups: usize,
    /// Older copies (next to the vault or in the backups) that should have gone but could not
    /// be removed. The new password is in force either way.
    old_copies_left: bool,
}

/// Changes the master password. With `remove_backups` the vault's older copies in the backups
/// (here and at the second place) are removed too – the interface has asked for that.
#[tauri::command]
pub async fn enigma_change_password(
    app: AppHandle,
    current: String,
    new: String,
    remove_backups: bool,
) -> Result<PasswordChanged, CommandError> {
    let (current, new) = (Zeroizing::new(current), Zeroizing::new(new));
    blocking(app, move |app| {
        let change = guessing_slowed(app, || {
            with_session(app, |session| {
                session.change_password(&current, &new, KdfParams::STANDARD, now_ms())
            })
        })?;
        // The new password is in force now: nothing below may report the change as failed.
        let mut changed = PasswordChanged {
            removed_backups: 0,
            old_copies_left: change.old_states_left > 0,
        };
        if remove_backups {
            let state = app.state::<AppState>();
            let second = second_backup_root(&state).ok().flatten();
            let mut roots = Vec::new();
            let _ = with_workspace(&state, |workspace| {
                roots.push(workspace.dir().to_path_buf());
                if let Some(second) = &second {
                    roots.push(second.join(workspace.workspace_id()));
                }
                for root in &roots {
                    // The new state first, so a backup exists before the old ones go.
                    let tidied = workspace
                        .backup_vault(root)
                        .and_then(|_| workspace.remove_old_vault_backups(root));
                    match tidied {
                        Ok(removed) => changed.removed_backups += removed,
                        Err(_) => changed.old_copies_left = true,
                    }
                }
                Ok(())
            });
        }
        Ok(changed)
    })
    .await
}

/// Writes an encrypted copy of the vault to a file the user picks; `None` if cancelled. Also the
/// way to put the own state aside after the vault file was changed from outside.
#[tauri::command]
pub async fn enigma_export(app: AppHandle) -> Result<Option<String>, CommandError> {
    // Locked meanwhile? Then no dialog.
    with_session(&app, |_| Ok(()))?;
    let Some(target) = choose_file(&app, |app| {
        app.dialog()
            .file()
            .set_file_name(format!("alturing-enigma.{FILE_EXTENSION}"))
            .add_filter("ENIGMA", &[FILE_EXTENSION])
            .blocking_save_file()
    })
    .await?
    else {
        return Ok(None);
    };
    blocking(app, move |app| {
        with_session(app, |session| session.write_copy(&target, now_ms()))?;
        Ok(Some(target.display().to_string()))
    })
    .await
}

/// Reads a browser's CSV export the user picks into the vault; `None` if cancelled. The file is
/// plain text – the interface has said so – and stays where it is.
#[tauri::command]
pub async fn enigma_import_csv(app: AppHandle) -> Result<Option<MergeCount>, CommandError> {
    with_session(&app, |_| Ok(()))?;
    let Some(source) = choose_file(&app, |app| {
        app.dialog()
            .file()
            .add_filter("CSV", &["csv"])
            .blocking_pick_file()
    })
    .await?
    else {
        return Ok(None);
    };
    blocking(app, move |app| {
        let bytes = read_picked(&source, MAX_CSV_BYTES)?;
        with_session(app, |session| session.import_csv(&bytes, now_ms())).map(Some)
    })
    .await
}

/// Lets the user pick another vault file to take entries from; returns its name, `None` if
/// cancelled. Its master password follows with `enigma_import_vault`.
#[tauri::command]
pub async fn enigma_pick_vault(app: AppHandle) -> Result<Option<String>, CommandError> {
    with_session(&app, |_| Ok(()))?;
    let Some(source) = choose_file(&app, |app| {
        app.dialog()
            .file()
            .add_filter("ENIGMA", &[FILE_EXTENSION])
            .blocking_pick_file()
    })
    .await?
    else {
        return Ok(None);
    };
    let name = source
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let state = app.state::<VaultState>();
    *state.pending_import.lock().map_err(|_| unavailable())? = Some(source);
    Ok(Some(name))
}

/// Merges the entries of the picked vault file, opened with `password`, into the vault.
#[tauri::command]
pub async fn enigma_import_vault(
    app: AppHandle,
    password: String,
) -> Result<MergeCount, CommandError> {
    let password = Zeroizing::new(password);
    blocking(app, move |app| {
        let state = app.state::<VaultState>();
        let source = state
            .pending_import
            .lock()
            .map_err(|_| unavailable())?
            .clone()
            .ok_or_else(|| invalid("no vault file was picked"))?;
        let bytes = read_picked(&source, store::MAX_FILE_BYTES)?;
        let entries = entries_of(&bytes, &password)?;
        let count = with_session(app, |session| session.merge(entries, now_ms()))?;
        *state.pending_import.lock().map_err(|_| unavailable())? = None;
        Ok(count)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wrong_passwords_cost_more_and_more_time_up_to_a_minute() {
        let mut attempts = Attempts::default();
        for _ in 0..FREE_ATTEMPTS {
            attempts.note_failure();
            assert!(attempts.wait().is_zero());
        }
        let mut previous = Duration::ZERO;
        for _ in 0..5 {
            attempts.note_failure();
            let wait = attempts.wait();
            assert!(wait > previous && wait <= LONGEST_WAIT, "{wait:?}");
            previous = wait;
        }
        for _ in 0..20 {
            attempts.note_failure();
        }
        assert!(attempts.wait() > Duration::from_secs(58) && attempts.wait() <= LONGEST_WAIT);
    }
}
