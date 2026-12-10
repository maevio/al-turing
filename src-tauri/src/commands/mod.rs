//! IPC commands. Each one is a thin wrapper around `notiz-core`; no logic of its own.

pub mod calendars;
pub mod cleanup;
pub mod collections;
pub mod enigma;
pub mod files;
mod frame;
pub mod import;
pub mod integrity;
pub mod links;
pub mod mail;
pub mod outside;
pub mod profiles;
pub mod storage;
pub mod upload;
pub mod workspaces;

use notiz_core::journal::SaveOutcome;
use notiz_core::snapshot::SnapshotKind;
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use notiz_core::{CoreError, ErrorKind};
use serde::{Deserialize, Serialize};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::AppState;
use crate::external;

/// Error shape the frontend receives: a stable kind for translated messages plus details.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandError {
    kind: &'static str,
    message: String,
}

impl From<CoreError> for CommandError {
    fn from(error: CoreError) -> Self {
        CommandError {
            kind: kind_name(error.kind()),
            message: error.to_string(),
        }
    }
}

fn kind_name(kind: ErrorKind) -> &'static str {
    match kind {
        ErrorKind::DiskFull => "diskFull",
        ErrorKind::PermissionDenied => "permissionDenied",
        ErrorKind::Locked => "locked",
        ErrorKind::Damaged => "damaged",
        ErrorKind::NewerVersion => "newerVersion",
        ErrorKind::WrongPassword => "wrongPassword",
        ErrorKind::VaultLocked => "vaultLocked",
        ErrorKind::VaultChanged => "vaultChanged",
        ErrorKind::MailAuth => "mailAuth",
        ErrorKind::MailTls => "mailTls",
        ErrorKind::MailConnect => "mailConnect",
        ErrorKind::MailServer => "mailServer",
        ErrorKind::Other => "other",
    }
}

fn invalid(message: &str) -> CommandError {
    CommandError {
        kind: "invalidRequest",
        message: message.to_owned(),
    }
}

/// Runs blocking storage work (fsync, loading) on a blocking thread so the async runtime stays free.
async fn blocking<T, F>(app: AppHandle, action: F) -> Result<T, CommandError>
where
    T: Send + 'static,
    F: FnOnce(&Workspace) -> Result<T, CoreError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        with_workspace(&state, action)
    })
    .await
    .map_err(|_| CommandError {
        kind: "other",
        message: "background task failed".into(),
    })?
}

/// Runs `action` with the open workspace (read lock: commands run in parallel).
fn with_workspace<T>(
    state: &AppState,
    action: impl FnOnce(&Workspace) -> Result<T, CoreError>,
) -> Result<T, CommandError> {
    let guard = state.workspace.read().map_err(|_| CommandError {
        kind: "other",
        message: "workspace state is unavailable".into(),
    })?;
    let workspace = guard.as_ref().ok_or_else(|| CommandError {
        kind: "notOpen",
        message: state
            .open_error
            .clone()
            .unwrap_or_else(|| "workspace is not open".into()),
    })?;
    Ok(action(workspace)?)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    core_version: &'static str,
    /// When the process started (ms since 1970), for the start-time measurement (OFF-14).
    started_at_ms: u64,
}

static STARTED: std::sync::OnceLock<u64> = std::sync::OnceLock::new();

/// Remembers when the process started; called first thing in `run`.
pub fn mark_process_start() {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| u64::try_from(elapsed.as_millis()).unwrap_or(0));
    let _ = STARTED.set(now);
}

#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        core_version: notiz_core::version(),
        started_at_ms: STARTED.get().copied().unwrap_or(0),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInfo {
    workspace_id: String,
    workspace_doc_id: String,
}

#[tauri::command]
pub async fn workspace_info(app: AppHandle) -> Result<WorkspaceInfo, CommandError> {
    blocking(app, |workspace| {
        Ok(WorkspaceInfo {
            workspace_id: workspace.workspace_id().to_owned(),
            workspace_doc_id: workspace.workspace_doc_id().to_owned(),
        })
    })
    .await
}

#[tauri::command]
pub async fn create_doc(app: AppHandle, kind: String) -> Result<String, CommandError> {
    let kind = match kind.as_str() {
        "workspace" => DocKind::Workspace,
        "page" => DocKind::Page,
        "canvas" => DocKind::Canvas,
        "database" => DocKind::Database,
        _ => return Err(invalid("unknown document kind")),
    };
    blocking(app, move |workspace| workspace.create_doc(kind)).await
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum SaveResult {
    /// Durably stored; the UI may show "saved".
    #[serde(rename_all = "camelCase")]
    Saved { last_seq: i64 },
    /// Stored in the emergency journal only; the UI must show a persistent warning (BH-SAVE-05).
    #[serde(rename_all = "camelCase")]
    Journaled { kind: &'static str, message: String },
}

/// Binary IPC (D-11): body = framed document id + one Yjs update (see `frame`).
#[tauri::command]
pub async fn append_update(
    app: AppHandle,
    request: Request<'_>,
) -> Result<SaveResult, CommandError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(invalid("expected a binary body"));
    };
    let (doc_id, update) = frame::split(body).ok_or_else(|| invalid("malformed update frame"))?;
    let (doc_id, update) = (doc_id.to_owned(), update.to_vec());
    let outcome = blocking(app, move |workspace| {
        workspace.save_updates(&doc_id, vec![update])
    })
    .await?;
    match outcome {
        SaveOutcome::Saved { last_seq } => Ok(SaveResult::Saved { last_seq }),
        SaveOutcome::Journaled { error } => Ok(SaveResult::Journaled {
            kind: kind_name(error.kind()),
            message: error.to_string(),
        }),
    }
}

/// Binary response: the merged document state as one Yjs update.
#[tauri::command]
pub async fn load_doc(app: AppHandle, doc_id: String) -> Result<Response, CommandError> {
    let state = blocking(app, move |workspace| workspace.load_state(&doc_id)).await?;
    Ok(Response::new(state))
}

/// Header of an attachment upload; the file bytes follow in the same frame.
#[derive(Deserialize)]
struct AttachmentHeader {
    mime: String,
    name: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredAttachment {
    pub(crate) hash: String,
    pub(crate) size: u64,
}

/// Binary IPC: body = frame of a JSON header (type, file name) and the file bytes (MED-03).
#[tauri::command]
pub async fn put_attachment(
    app: AppHandle,
    request: Request<'_>,
) -> Result<StoredAttachment, CommandError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(invalid("expected a binary body"));
    };
    let (header, bytes) =
        frame::split(body).ok_or_else(|| invalid("malformed attachment frame"))?;
    let header: AttachmentHeader =
        serde_json::from_str(header).map_err(|_| invalid("malformed attachment header"))?;
    let bytes = bytes.to_vec();
    let info = blocking(app, move |workspace| {
        workspace.put_attachment(&bytes, &header.mime, header.name.as_deref())
    })
    .await?;
    Ok(StoredAttachment {
        hash: info.hash,
        size: info.size,
    })
}

/// Binary response: frame of the media type and the attachment's bytes.
#[tauri::command]
pub async fn load_attachment(app: AppHandle, hash: String) -> Result<Response, CommandError> {
    let (mime, bytes) = blocking(app, move |workspace| workspace.attachment(&hash)).await?;
    Ok(Response::new(frame::join(&mime, &bytes)))
}

/// Full-text search over the pages that are not in the trash (M4-2); best hits first. The filter
/// narrows it to a part of the tree, a kind or a window in time (SR-07).
#[tauri::command]
pub async fn search(
    app: AppHandle,
    query: String,
    limit: Option<usize>,
    filter: Option<notiz_core::search_filter::SearchFilter>,
) -> Result<Vec<notiz_core::search::SearchHit>, CommandError> {
    // A list longer than this is never shown; it also bounds the work per keystroke.
    let limit = limit.unwrap_or(50).min(200);
    let filter = filter.unwrap_or_default();
    blocking(app, move |workspace| {
        workspace.search_in(&query, limit, &filter)
    })
    .await
}

/// The date values of all collections in a time window (ms since 1970), for the calendar (D-93).
#[tauri::command]
pub async fn calendar_items(
    app: AppHandle,
    from_ms: f64,
    to_ms: f64,
) -> Result<Vec<notiz_core::calendar::CalendarItem>, CommandError> {
    blocking(app, move |workspace| {
        workspace.calendar_items(from_ms, to_ms)
    })
    .await
}

/// The pages whose content changed last (NAV-07, M14-3).
#[tauri::command]
pub async fn recently_edited(
    app: AppHandle,
    limit: usize,
) -> Result<Vec<notiz_core::recent::RecentEdit>, CommandError> {
    blocking(app, move |workspace| {
        workspace.recently_edited(limit.min(200))
    })
    .await
}

/// Paragraph markers and check list items on the visible pages (M14-7, NAV-21); for the search by
/// marker narrowed like the search by words (SR-07).
#[tauri::command]
pub async fn marker_places(
    app: AppHandle,
    limit: usize,
    filter: Option<notiz_core::search_filter::SearchFilter>,
) -> Result<notiz_core::markers::MarkerOverview, CommandError> {
    let filter = filter.unwrap_or_default();
    blocking(app, move |workspace| {
        workspace.marker_places_in(limit.min(MAX_MARKER_PLACES), &filter)
    })
    .await
}

/// More places than this make the overview unwieldy; the list says when it is cut short.
const MAX_MARKER_PLACES: usize = 5000;

/// What links to a page and where its title is named without a link (NAV-16).
#[tauri::command]
pub async fn backlinks(
    app: AppHandle,
    page_id: String,
) -> Result<notiz_core::backlinks::Backlinks, CommandError> {
    blocking(app, move |workspace| workspace.backlinks(&page_id)).await
}

/// The versions of a page, newest first (OFF-03).
#[tauri::command]
pub async fn list_versions(
    app: AppHandle,
    doc_id: String,
) -> Result<Vec<notiz_core::snapshot::VersionInfo>, CommandError> {
    blocking(app, move |workspace| workspace.list_versions(&doc_id)).await
}

/// One version's full state as binary (preview and restore).
#[tauri::command]
pub async fn load_version(
    app: AppHandle,
    doc_id: String,
    version_id: i64,
) -> Result<Response, CommandError> {
    let state = blocking(app, move |workspace| {
        workspace.load_version(&doc_id, version_id)
    })
    .await?;
    Ok(Response::new(state))
}

/// Stores a version of the current state: `named` (with a name) or `pre-restore` (D-21).
#[tauri::command]
pub async fn create_version(
    app: AppHandle,
    doc_id: String,
    kind: String,
    label: Option<String>,
) -> Result<notiz_core::snapshot::VersionInfo, CommandError> {
    let kind = match kind.as_str() {
        "named"
            if label
                .as_deref()
                .is_some_and(|label| !label.trim().is_empty()) =>
        {
            SnapshotKind::Named
        }
        "named" => return Err(invalid("a named version needs a name")),
        "pre-restore" => SnapshotKind::PreRestore,
        _ => return Err(invalid("unknown version kind")),
    };
    blocking(app, move |workspace| {
        workspace.create_version(&doc_id, kind, label.as_deref())
    })
    .await
}

/// Stores an automatic version if the page changed since its last one (leaving the page).
#[tauri::command]
pub async fn version_point(app: AppHandle, doc_id: String) -> Result<bool, CommandError> {
    blocking(app, move |workspace| workspace.version_point(&doc_id)).await
}

/// Opens a web or e-mail link with the system's default app; the UI has asked the user first.
#[tauri::command]
pub fn open_external(app: AppHandle, url: String) -> Result<(), CommandError> {
    let url = external::openable(&url)
        .ok_or_else(|| invalid("only web, e-mail and phone links can be opened"))?;
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|error| CommandError {
            kind: "other",
            message: error.to_string(),
        })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupStatus {
    /// Milliseconds since the epoch; `None` if there is no backup yet.
    last_backup_at: Option<i64>,
    /// Why the last backup or its copy to the second place failed; `None` if it worked. The status
    /// bar shows it, so a backup that keeps failing does not go unnoticed (D-125).
    problem: Option<String>,
}

#[tauri::command]
pub async fn backup_status(app: AppHandle) -> Result<BackupStatus, CommandError> {
    let problem = app
        .state::<AppState>()
        .backup_problem
        .lock()
        .map_err(|_| storage::lock_error())?
        .clone();
    blocking(app, move |workspace| {
        Ok(BackupStatus {
            last_backup_at: workspace.latest_backup_at()?,
            problem,
        })
    })
    .await
}

/// Asks the user where to save and writes the rescue file there (BH-SAVE-05), e.g. on a USB stick
/// when the disk is full. Returns the path, or `None` if the user cancelled.
#[tauri::command]
pub async fn save_rescue_file(
    app: AppHandle,
    name: String,
    contents: String,
) -> Result<Option<String>, CommandError> {
    // Only a file name is suggested; the folder is the user's choice in the dialog.
    let name = name.replace(['/', '\\'], "-");
    tauri::async_runtime::spawn_blocking(move || {
        let Some(chosen) = app
            .dialog()
            .file()
            .set_file_name(&name)
            .add_filter("Markdown", &["md"])
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let path = chosen
            .into_path()
            .map_err(|_| invalid("the chosen location is not a file path"))?;
        notiz_core::atomic::write(&path, contents.as_bytes())?;
        Ok(Some(path.display().to_string()))
    })
    .await
    .map_err(|_| CommandError {
        kind: "other",
        message: "background task failed".into(),
    })?
}

/// Asks the user where to save the changed keyboard shortcuts and writes them there (D-149).
/// Returns the path, or `None` if the user cancelled.
#[tauri::command]
pub async fn save_shortcuts_file(
    app: AppHandle,
    contents: String,
) -> Result<Option<String>, CommandError> {
    let Some(path) = choose_file(&app, |app| {
        app.dialog()
            .file()
            .set_file_name("alturing-shortcuts.json")
            .add_filter("JSON", &["json"])
            .blocking_save_file()
    })
    .await?
    else {
        return Ok(None);
    };
    tauri::async_runtime::spawn_blocking(move || {
        notiz_core::atomic::write(&path, contents.as_bytes())?;
        Ok(Some(path.display().to_string()))
    })
    .await
    .map_err(|_| CommandError {
        kind: "other",
        message: "background task failed".into(),
    })?
}

/// Lets the user choose a file of keyboard shortcuts and returns its text (D-149); what it holds
/// is checked by the interface. `None` if the user cancelled.
#[tauri::command]
pub async fn open_shortcuts_file(app: AppHandle) -> Result<Option<String>, CommandError> {
    let Some(path) = choose_file(&app, |app| {
        app.dialog()
            .file()
            .add_filter("JSON", &["json"])
            .blocking_pick_file()
    })
    .await?
    else {
        return Ok(None);
    };
    tauri::async_runtime::spawn_blocking(move || {
        Ok(Some(notiz_core::settings::read_preferences_file(&path)?))
    })
    .await
    .map_err(|_| CommandError {
        kind: "other",
        message: "background task failed".into(),
    })?
}

/// Result of an export: where the archive went and what it holds.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    path: String,
    #[serde(flatten)]
    report: notiz_core::export::ExportReport,
}

/// Runs a file dialog off the main thread; `None` if the user cancelled.
async fn choose_file(
    app: &AppHandle,
    pick: impl FnOnce(&AppHandle) -> Option<tauri_plugin_dialog::FilePath> + Send + 'static,
) -> Result<Option<std::path::PathBuf>, CommandError> {
    let app = app.clone();
    let chosen = tauri::async_runtime::spawn_blocking(move || pick(&app))
        .await
        .map_err(|_| CommandError {
            kind: "other",
            message: "background task failed".into(),
        })?;
    chosen
        .map(|file| {
            file.into_path()
                .map_err(|_| invalid("the chosen location is not a file path"))
        })
        .transpose()
}

/// Lossless export of the whole workspace to a file the user picks (IO-15); `None` if cancelled.
#[tauri::command]
pub async fn export_workspace(
    app: AppHandle,
    suggested_name: String,
) -> Result<Option<ExportResult>, CommandError> {
    // Only a file name is suggested; the folder is the user's choice in the dialog.
    let name = suggested_name.replace(['/', '\\'], "-");
    let Some(path) = choose_file(&app, move |app| {
        app.dialog()
            .file()
            .set_file_name(&name)
            .add_filter("ZIP", &["zip"])
            .blocking_save_file()
    })
    .await?
    else {
        return Ok(None);
    };
    let target = path.clone();
    let report = blocking(app, move |workspace| workspace.export_archive(&target)).await?;
    Ok(Some(ExportResult {
        path: path.display().to_string(),
        report,
    }))
}

/// Markdown export (IO-11) of everything or of one page with its sub-pages, as a ZIP the user
/// places; `None` if cancelled. `untitled` and `attachments_folder` are names in the UI language.
#[tauri::command]
pub async fn export_markdown(
    app: AppHandle,
    suggested_name: String,
    root: Option<String>,
    untitled: String,
    attachments_folder: String,
    collection_headers: notiz_core::collection::csv::CsvHeaders,
    done_tag: Option<String>,
) -> Result<Option<ExportResult>, CommandError> {
    let name = suggested_name.replace(['/', '\\'], "-");
    let Some(path) = choose_file(&app, move |app| {
        app.dialog()
            .file()
            .set_file_name(&name)
            .add_filter("ZIP", &["zip"])
            .blocking_save_file()
    })
    .await?
    else {
        return Ok(None);
    };
    let options = notiz_core::export::MarkdownOptions {
        root,
        untitled,
        attachments_folder: notiz_core::export::file_name(&attachments_folder, "attachments"),
        collection_headers,
        done_tag: done_tag.unwrap_or_else(|| "done".to_owned()),
    };
    let target = path.clone();
    let report = blocking(app, move |workspace| {
        workspace.export_markdown(&target, &options)
    })
    .await?;
    Ok(Some(ExportResult {
        path: path.display().to_string(),
        report: notiz_core::export::ExportReport {
            pages: report.pages,
            attachments: report.attachments,
            bytes: report.bytes,
        },
    }))
}

/// What the HTML export needs besides the file: the pages, and its names and words in the UI
/// language.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HtmlExport {
    suggested_name: String,
    /// Only this page and its sub-pages; `None` for everything.
    root: Option<String>,
    untitled: String,
    attachments_folder: String,
    collection_headers: notiz_core::collection::csv::CsvHeaders,
    done_tag: String,
    language: String,
    /// Heading of the overview.
    title: String,
    overview: String,
    subpages: String,
}

/// HTML export (IO-13, D-147) of everything or of one page with its sub-pages, as a ZIP the user
/// places; `None` if cancelled.
#[tauri::command]
pub async fn export_html(
    app: AppHandle,
    options: HtmlExport,
) -> Result<Option<ExportResult>, CommandError> {
    let name = options.suggested_name.replace(['/', '\\'], "-");
    let Some(path) = choose_file(&app, move |app| {
        app.dialog()
            .file()
            .set_file_name(&name)
            .add_filter("ZIP", &["zip"])
            .blocking_save_file()
    })
    .await?
    else {
        return Ok(None);
    };
    let options = notiz_core::export::HtmlOptions {
        files: notiz_core::export::MarkdownOptions {
            root: options.root,
            untitled: options.untitled,
            attachments_folder: notiz_core::export::file_name(
                &options.attachments_folder,
                "attachments",
            ),
            collection_headers: options.collection_headers,
            done_tag: options.done_tag,
        },
        language: options.language,
        title: options.title,
        overview: options.overview,
        subpages: options.subpages,
    };
    let target = path.clone();
    let report = blocking(app, move |workspace| {
        workspace.export_html(&target, &options)
    })
    .await?;
    Ok(Some(ExportResult {
        path: path.display().to_string(),
        report: notiz_core::export::ExportReport {
            pages: report.pages,
            attachments: report.attachments,
            bytes: report.bytes,
        },
    }))
}

/// Imports an export archive the user picks into this (empty) workspace; `None` if cancelled.
#[tauri::command]
pub async fn import_workspace(
    app: AppHandle,
) -> Result<Option<notiz_core::export::ImportReport>, CommandError> {
    let Some(path) = choose_file(&app, |app| {
        app.dialog()
            .file()
            .add_filter("ZIP", &["zip"])
            .blocking_pick_file()
    })
    .await?
    else {
        return Ok(None);
    };
    let report = blocking(app, move |workspace| workspace.import_archive(&path)).await?;
    Ok(Some(report))
}

/// The frontend announces that it will confirm closing (after flushing its write queues).
#[tauri::command]
pub fn register_close_guard(state: tauri::State<'_, AppState>) {
    if let Ok(mut guard) = state.close.lock() {
        guard.registered = true;
    }
}

/// The frontend has written everything (or the user chose to quit anyway): quit now.
#[tauri::command]
pub fn confirm_close(app: AppHandle, state: tauri::State<'_, AppState>) {
    if let Ok(mut guard) = state.close.lock() {
        guard.confirmed = true;
    }
    app.exit(0);
}

/// Debug builds only: name of the self-test scenario from NOTIZ_SELFTEST (docs/TESTING.md §1).
#[tauri::command]
pub fn selftest_scenario() -> Option<String> {
    if cfg!(debug_assertions) {
        std::env::var("NOTIZ_SELFTEST").ok()
    } else {
        None
    }
}

/// Debug builds only: prints an intermediate self-test line and keeps running, so that a test
/// harness can act at that moment (e.g. kill the app hard for DS-T15).
#[tauri::command]
pub fn selftest_mark(json: String) {
    if cfg!(debug_assertions) && std::env::var("NOTIZ_SELFTEST").is_ok() {
        println!("SELFTEST_MARK {json}");
    }
}

/// Debug builds only: prints the self-test result as one line and quits the app.
#[tauri::command]
pub fn selftest_report(app: tauri::AppHandle, json: String) {
    if cfg!(debug_assertions) && std::env::var("NOTIZ_SELFTEST").is_ok() {
        println!("SELFTEST_REPORT {json}");
        app.exit(0);
    }
}
