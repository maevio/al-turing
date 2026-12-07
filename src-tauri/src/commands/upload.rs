//! Large attachments in pieces (M6-4, D-68, R-27): the window sends a file in pieces of a few
//! megabytes; the core writes them to a temp file and hashes them on the way. Neither side holds
//! the whole file in memory, so even videos of several gigabytes can be inserted.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

use notiz_core::attachments::Upload;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager};

use super::storage::failed;
use super::{CommandError, StoredAttachment, blocking, frame, invalid};

/// Uploads in progress, by number; each belongs to the workspace folder it was started in.
#[derive(Default)]
pub struct Uploads {
    next: AtomicU64,
    open: Mutex<HashMap<u64, (PathBuf, Upload)>>,
}

impl Uploads {
    fn take(&self, id: u64) -> Result<(PathBuf, Upload), CommandError> {
        self.open
            .lock()
            .map_err(|_| failed("uploads are unavailable"))?
            .remove(&id)
            .ok_or_else(|| invalid("unknown upload"))
    }

    fn keep(&self, id: u64, upload: (PathBuf, Upload)) -> Result<(), CommandError> {
        self.open
            .lock()
            .map_err(|_| failed("uploads are unavailable"))?
            .insert(id, upload);
        Ok(())
    }
}

#[tauri::command]
pub async fn upload_begin(app: AppHandle) -> Result<u64, CommandError> {
    let upload = blocking(app.clone(), |workspace| {
        Ok((workspace.dir().to_path_buf(), workspace.begin_upload()?))
    })
    .await?;
    let uploads = app.state::<Uploads>();
    let id = uploads.next.fetch_add(1, Ordering::Relaxed);
    uploads.keep(id, upload)?;
    Ok(id)
}

/// Binary body: frame of the upload number and the next piece. Returns the bytes received so far.
#[tauri::command]
pub async fn upload_chunk(app: AppHandle, request: Request<'_>) -> Result<u64, CommandError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(invalid("expected a binary body"));
    };
    let (header, bytes) = frame::split(body).ok_or_else(|| invalid("malformed upload frame"))?;
    let id: u64 = header
        .parse()
        .map_err(|_| invalid("malformed upload number"))?;
    let bytes = bytes.to_vec();
    tauri::async_runtime::spawn_blocking(move || {
        let uploads = app.state::<Uploads>();
        // Taken out while writing, so other uploads go on meanwhile.
        let (dir, mut upload) = uploads.take(id)?;
        let written = upload.append(&bytes).map_err(CommandError::from);
        let size = upload.size();
        // A failed piece ends the upload: dropping it removes the temp file.
        written?;
        uploads.keep(id, (dir, upload))?;
        Ok(size)
    })
    .await
    .map_err(|_| failed("background task failed"))?
}

#[tauri::command]
pub async fn upload_finish(
    app: AppHandle,
    id: u64,
    mime: String,
    name: Option<String>,
) -> Result<StoredAttachment, CommandError> {
    let (dir, upload) = app.state::<Uploads>().take(id)?;
    let info = blocking(app, move |workspace| {
        if workspace.dir() != dir {
            return Err(notiz_core::CoreError::Io(std::io::Error::other(
                "the workspace changed during the upload",
            )));
        }
        workspace.finish_upload(upload, &mime, name.as_deref())
    })
    .await?;
    Ok(StoredAttachment {
        hash: info.hash,
        size: info.size,
    })
}

/// Cancels an upload; the pieces received so far are removed.
#[tauri::command]
pub fn upload_abort(app: AppHandle, id: u64) -> Result<(), CommandError> {
    drop(app.state::<Uploads>().take(id)?);
    Ok(())
}
