//! File attachments as blocks (MED-02, D-65): their details, and opening them with the system's
//! apps through a read-only copy (notiz_core::opening). Files that run programs are only shown in
//! their folder, never opened from here. Images reach the window through the app's own address
//! `bwfile://` (D-66): the webview loads them itself, only when shown, as previews for large photos.

use std::path::PathBuf;

use notiz_core::attachments::{AttachmentDetails, AttachmentStore, UNKNOWN_MIME};
use notiz_core::{opening, previews};
use tauri::http::{Request, Response, StatusCode, header};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

use super::storage::failed;
use super::{CommandError, blocking};
use crate::AppState;

/// Size, type and original name of an attachment; `None` if it is not registered.
#[tauri::command]
pub async fn attachment_details(
    app: AppHandle,
    hash: String,
) -> Result<Option<AttachmentDetails>, CommandError> {
    blocking(app, move |workspace| workspace.attachment_details(&hash)).await
}

/// Writes (or finds) the read-only copy to open or show.
async fn copy_of(app: &AppHandle, hash: String, name: String) -> Result<PathBuf, CommandError> {
    let folder = app
        .state::<AppState>()
        .paths
        .as_ref()
        .map(|paths| paths.opened())
        .ok_or_else(|| failed("no folder for opened attachments"))?;
    blocking(app.clone(), move |workspace| {
        opening::prepare_copy(workspace.attachments(), &hash, &name, &folder)
    })
    .await
}

/// Opens the attachment with the system's default app for its type.
#[tauri::command]
pub async fn open_attachment(
    app: AppHandle,
    hash: String,
    name: String,
) -> Result<(), CommandError> {
    let copy = copy_of(&app, hash, name).await?;
    // Decided by the name of the copy: that is what the system sees.
    let shown_name = copy
        .file_name()
        .map(|name| name.to_string_lossy().into_owned());
    if shown_name.as_deref().is_none_or(opening::is_risky) {
        return Err(CommandError {
            kind: "unsafeType",
            message: "files of this type can run programs; they are only shown in their folder"
                .into(),
        });
    }
    app.opener()
        .open_path(copy.to_string_lossy(), None::<&str>)
        .map_err(|error| failed(error.to_string()))
}

/// Shows the attachment's copy in the file manager (also for types that are never opened here).
#[tauri::command]
pub async fn reveal_attachment(
    app: AppHandle,
    hash: String,
    name: String,
) -> Result<(), CommandError> {
    let copy = copy_of(&app, hash, name).await?;
    app.opener()
        .reveal_item_in_dir(&copy)
        .map_err(|error| failed(error.to_string()))
}

/// Name of the app's own address for images (`bwfile://localhost/<hash>?v=preview`).
pub const SCHEME: &str = "bwfile";

/// Answers a request for `bwfile://localhost/<hash>` with the image: its preview for large
/// photos (`?v=preview`), otherwise the original. Content never changes under a hash, so the
/// webview may keep it as long as it likes.
pub fn serve(app: &AppHandle, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let refused = |status: StatusCode| {
        Response::builder()
            .status(status)
            .body(Vec::new())
            .unwrap_or_default()
    };
    let hash = request.uri().path().trim_start_matches('/').to_owned();
    let preview = request.uri().query() == Some("v=preview");
    let state = app.state::<AppState>();
    let Some(cache) = state.paths.as_ref().map(|paths| paths.previews()) else {
        return refused(StatusCode::INTERNAL_SERVER_ERROR);
    };
    // Only what is needed is taken while holding the workspace; the work happens after.
    let found = state.workspace.read().ok().and_then(|guard| {
        guard.as_ref().map(|workspace| {
            let mime = workspace
                .attachment_details(&hash)
                .ok()
                .flatten()
                .map_or_else(|| UNKNOWN_MIME.to_owned(), |details| details.mime);
            (workspace.dir().join("attachments"), mime)
        })
    });
    let Some((root, mime)) = found else {
        return refused(StatusCode::SERVICE_UNAVAILABLE);
    };
    let store = AttachmentStore::new(root);
    let result = if preview {
        previews::shown(&store, &hash, &mime, &cache)
    } else {
        store
            .get(&hash)
            .map(|bytes| previews::Shown { mime, bytes })
    };
    match result {
        Ok(shown) => {
            if cfg!(debug_assertions) && std::env::var("NOTIZ_SELFTEST").is_ok() {
                // The self-test "image-previews" counts what the window asked for.
                println!("SERVED {hash} {} {}", shown.mime, shown.bytes.len());
            }
            Response::builder()
                .header(header::CONTENT_TYPE, shown.mime)
                .header(header::CACHE_CONTROL, "max-age=31536000, immutable")
                .body(shown.bytes)
                .unwrap_or_default()
        }
        Err(_) => refused(StatusCode::NOT_FOUND),
    }
}
