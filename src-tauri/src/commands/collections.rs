//! Collections and their records (M7-2, M7-3, D-69, D-71): records and their values are written by
//! the core, together with the projection the views read.

use std::sync::Mutex;

use notiz_core::collection::csv::{CsvHeaders, CsvImportReport, CsvMapping, CsvPreview, ParsedCsv};
use notiz_core::collection::{
    ColumnSummary, CopiedRecord, RecordCopy, RecordCover, RecordRow, TypeChangePreview, Value,
    ViewPage, ViewQuery,
};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

use super::{CommandError, blocking, choose_file, frame, invalid};

const MAX_CSV_BYTES: u64 = 1024 * 1024 * 1024;

/// The CSV file the user picked, until they decide how to import it. The webview gets to see its
/// columns, but never names a file to read: only what was chosen in the system's dialog is read.
#[derive(Default)]
pub struct PendingCsv(Mutex<Option<ParsedCsv>>);

#[tauri::command]
pub async fn create_records(
    app: AppHandle,
    collection_id: String,
    titles: Vec<String>,
) -> Result<Vec<RecordRow>, CommandError> {
    blocking(app, move |workspace| {
        workspace.create_records(&collection_id, titles)
    })
    .await
}

/// A new, empty record template in a collection (TPL-02, D-109).
#[tauri::command]
pub async fn create_record_template(
    app: AppHandle,
    collection_id: String,
    title: String,
) -> Result<RecordRow, CommandError> {
    blocking(app, move |workspace| {
        workspace.create_record_template(&collection_id, &title)
    })
    .await
}

/// What to copy, in the header of the frame; the copied blocks are its payload.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct CopyHeader {
    source_id: String,
    title: String,
    template: bool,
}

/// A copy of a record or template as a record or template (D-109). Binary body: a frame with a
/// JSON header (source, title, template) and the copied blocks as one Yjs update.
#[tauri::command]
pub async fn copy_record(app: AppHandle, request: Request<'_>) -> Result<RecordRow, CommandError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(invalid("expected a binary body"));
    };
    let (header, content) = frame::split(body).ok_or_else(|| invalid("malformed copy frame"))?;
    let header: CopyHeader =
        serde_json::from_str(header).map_err(|_| invalid("malformed copy header"))?;
    let copy = RecordCopy {
        title: header.title,
        template: header.template,
        content: content.to_vec(),
    };
    blocking(app, move |workspace| {
        workspace.copy_record(&header.source_id, copy)
    })
    .await
}

/// Copies the records and templates of a collection into its duplicate, in one step (NAV-14,
/// D-133); the duplicate's schema and the blocks come from the frontend.
#[tauri::command]
pub async fn copy_records_into(
    app: AppHandle,
    source_collection_id: String,
    target_collection_id: String,
) -> Result<Vec<CopiedRecord>, CommandError> {
    blocking(app, move |workspace| {
        workspace.copy_records_into(&source_collection_id, &target_collection_id)
    })
    .await
}

/// The record templates of a collection in use, the oldest first.
#[tauri::command]
pub async fn record_templates(
    app: AppHandle,
    collection_id: String,
) -> Result<Vec<RecordRow>, CommandError> {
    blocking(app, move |workspace| {
        workspace.record_templates(&collection_id)
    })
    .await
}

/// Returns the title before, for undo.
#[tauri::command]
pub async fn set_record_title(
    app: AppHandle,
    record_id: String,
    title: String,
) -> Result<String, CommandError> {
    blocking(app, move |workspace| {
        workspace.set_record_title(&record_id, &title)
    })
    .await
}

/// Gives a record a cover, moves it or takes it away; returns the cover before, for undo.
#[tauri::command]
pub async fn set_record_cover(
    app: AppHandle,
    record_id: String,
    cover: Option<RecordCover>,
) -> Result<Option<RecordCover>, CommandError> {
    blocking(app, move |workspace| {
        workspace.set_record_cover(&record_id, cover)
    })
    .await
}

#[tauri::command]
pub async fn trash_records(
    app: AppHandle,
    record_ids: Vec<String>,
    trashed: bool,
) -> Result<(), CommandError> {
    blocking(app, move |workspace| {
        workspace.trash_records(record_ids, trashed)
    })
    .await
}

/// One range of a view, and how many records it has in all.
#[tauri::command]
pub async fn query_view(
    app: AppHandle,
    collection_id: String,
    query: ViewQuery,
    offset: usize,
    limit: usize,
) -> Result<ViewPage, CommandError> {
    blocking(app, move |workspace| {
        workspace.query_view(&collection_id, &query, offset, limit)
    })
    .await
}

/// Sets (or with `null` clears) one value of a record; returns the value before, for undo.
#[tauri::command]
pub async fn set_record_value(
    app: AppHandle,
    record_id: String,
    property_id: String,
    value: Option<Value>,
) -> Result<Option<Value>, CommandError> {
    blocking(app, move |workspace| {
        workspace.set_record_value(&record_id, &property_id, value)
    })
    .await
}

/// Where a record stands in a view; `null` if the view does not show it.
#[tauri::command]
pub async fn record_position(
    app: AppHandle,
    collection_id: String,
    query: ViewQuery,
    record_id: String,
) -> Result<Option<usize>, CommandError> {
    blocking(app, move |workspace| {
        workspace.record_position(&collection_id, &query, &record_id)
    })
    .await
}

/// What one column of a view adds up to (DB-30).
#[tauri::command]
pub async fn summarize_column(
    app: AppHandle,
    collection_id: String,
    query: ViewQuery,
    field: String,
) -> Result<ColumnSummary, CommandError> {
    blocking(app, move |workspace| {
        workspace.summarize_column(&collection_id, &query, &field)
    })
    .await
}

/// What changing a property's type would do to its values (DB-33).
#[tauri::command]
pub async fn type_change_preview(
    app: AppHandle,
    collection_id: String,
    property_id: String,
    new_type: String,
) -> Result<TypeChangePreview, CommandError> {
    blocking(app, move |workspace| {
        workspace.type_change_preview(&collection_id, &property_id, &new_type)
    })
    .await
}

/// Brings the schema projection up to date after the frontend saved a schema change.
#[tauri::command]
pub async fn refresh_collection(app: AppHandle, collection_id: String) -> Result<(), CommandError> {
    blocking(app, move |workspace| {
        workspace.refresh_collection(&collection_id)
    })
    .await
}

/// One record by its id, to open it as a page; `null` if there is no such record.
#[tauri::command]
pub async fn record_info(app: AppHandle, id: String) -> Result<Option<RecordRow>, CommandError> {
    blocking(app, move |workspace| workspace.record_info(&id)).await
}

/// Records in use whose title contains the text, for links.
#[tauri::command]
pub async fn find_records(
    app: AppHandle,
    text: String,
    limit: usize,
) -> Result<Vec<RecordRow>, CommandError> {
    blocking(app, move |workspace| workspace.find_records(&text, limit)).await
}

/// The records in the trash of any collection, the most recently trashed first.
#[tauri::command]
pub async fn trashed_records(app: AppHandle, limit: usize) -> Result<Vec<RecordRow>, CommandError> {
    blocking(app, move |workspace| workspace.trashed_records(limit)).await
}

/// Deletes records from the trash for good, after the confirmation in the app.
#[tauri::command]
pub async fn delete_records_forever(
    app: AppHandle,
    record_ids: Vec<String>,
) -> Result<(), CommandError> {
    blocking(app, move |workspace| {
        workspace.delete_records_forever(record_ids)
    })
    .await
}

/// Lets the user pick a CSV file and tells what is in it; `null` if cancelled (IO-06).
#[tauri::command]
pub async fn csv_pick(app: AppHandle) -> Result<Option<CsvPreview>, CommandError> {
    let Some(path) = choose_file(&app, |app| {
        app.dialog()
            .file()
            .add_filter("CSV", &["csv", "tsv", "txt"])
            .blocking_pick_file()
    })
    .await?
    else {
        return Ok(None);
    };
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        // It is read as a whole: a file of this size is no table anyone can mean.
        if std::fs::metadata(&path)?.len() > MAX_CSV_BYTES {
            return Err(std::io::Error::other("the file is larger than 1 GB"));
        }
        std::fs::read(path)
    })
    .await
    .map_err(|_| CommandError {
        kind: "other",
        message: "background task failed".into(),
    })?
    .map_err(|error| CommandError {
        kind: "other",
        message: error.to_string(),
    })?;
    let parsed = notiz_core::collection::csv::parse(&bytes);
    let preview = notiz_core::collection::csv::preview(&parsed);
    if let Ok(mut pending) = app.state::<PendingCsv>().0.lock() {
        *pending = Some(parsed);
    }
    Ok(Some(preview))
}

/// Imports the file picked last, all or nothing.
#[tauri::command]
pub async fn csv_import(
    app: AppHandle,
    collection_id: String,
    mappings: Vec<CsvMapping>,
) -> Result<CsvImportReport, CommandError> {
    // A copy: the file stays chosen until the import has worked, so that it can be tried again.
    let csv = app
        .state::<PendingCsv>()
        .0
        .lock()
        .ok()
        .and_then(|pending| pending.clone())
        .ok_or_else(|| CommandError {
            kind: "other",
            message: "no CSV file was chosen".into(),
        })?;
    let state = app.clone();
    let report = blocking(app, move |workspace| {
        workspace.import_csv(&collection_id, csv, mappings)
    })
    .await?;
    if let Ok(mut pending) = state.state::<PendingCsv>().0.lock() {
        *pending = None;
    }
    Ok(report)
}

/// A view as a CSV file the user places (IO-12); `null` if cancelled.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvExportResult {
    path: String,
    records: usize,
}

#[tauri::command]
pub async fn csv_export(
    app: AppHandle,
    collection_id: String,
    query: ViewQuery,
    fields: Vec<String>,
    headers: CsvHeaders,
    suggested_name: String,
) -> Result<Option<CsvExportResult>, CommandError> {
    let name = suggested_name.replace(['/', '\\'], "-");
    let Some(path) = choose_file(&app, move |app| {
        app.dialog()
            .file()
            .set_file_name(&name)
            .add_filter("CSV", &["csv"])
            .blocking_save_file()
    })
    .await?
    else {
        return Ok(None);
    };
    let target = path.clone();
    let records = blocking(app, move |workspace| {
        workspace.export_csv(&collection_id, &query, &fields, &headers, &target)
    })
    .await?;
    Ok(Some(CsvExportResult {
        path: path.display().to_string(),
        records,
    }))
}
