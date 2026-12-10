//! Moving whole workspaces in and out: export archive, Markdown export and imports.

use std::path::Path;
use std::sync::Arc;

use rusqlite::OptionalExtension;

use crate::collection;
use crate::db;
use crate::error::CoreError;
use crate::export::{
    self, ArchiveReader, ExportReport, HtmlOptions, ImportReport, MarkdownOptions, MarkdownReport,
};
use crate::import::{
    self, ImportControl, ImportLabels, ImportOutcome, ImportPhase, ImportProgress, ImportSource,
    Importer,
};
use crate::update_log::{self, DocKind};

use super::{DATABASE_FILE, Workspace};

impl Workspace {
    /// Runs an import in the background of the caller (D-83): reading can be cancelled, and what it
    /// read lands in one transaction. Between reading and storing the workspace stays usable.
    pub fn run_import(
        &self,
        source: &mut dyn ImportSource,
        labels: &ImportLabels,
        control: &ImportControl<'_>,
    ) -> Result<ImportOutcome, CoreError> {
        let store_attachment = |bytes: &[u8], mime: &str, name: Option<&str>| {
            let stored = self.put_attachment(bytes, mime, name)?;
            Ok(format!("attachment:{}", stored.hash))
        };
        let mut importer = Importer::new(control, &store_attachment);
        match source.read(&mut importer) {
            Err(CoreError::ImportCancelled) => return Ok(ImportOutcome::Cancelled),
            Err(error) => return Err(error),
            Ok(()) => {}
        }
        let imported = Arc::new(importer.finish()?);
        // The last chance: from here on it lands as a whole, or not at all.
        if control.cancel.load(std::sync::atomic::Ordering::Relaxed) {
            return Ok(ImportOutcome::Cancelled);
        }
        (control.progress)(ImportProgress {
            phase: ImportPhase::Storing,
            done: 0,
            total: 0,
        });
        let (tree, device, name, stored_labels, stored) = (
            self.workspace_doc_id.clone(),
            self.device_id.clone(),
            source.name(),
            labels.clone(),
            imported.clone(),
        );
        let done = self.writer.run(move |conn| {
            import::store(
                conn,
                &tree,
                &device,
                db::now_ms(),
                &name,
                &stored_labels,
                &stored,
            )
        })?;
        for doc in import::documents_of(&imported, &done) {
            self.indexer.changed(&doc);
        }
        self.indexer.changed(&self.workspace_doc_id);
        Ok(ImportOutcome::Done(done.result))
    }

    /// Writes a lossless export of the whole workspace to `target` (IO-15). Reads over its own
    /// connection, so saving goes on meanwhile.
    pub fn export_archive(&self, target: &Path) -> Result<ExportReport, CoreError> {
        export::write_archive(
            &self.dir.join(DATABASE_FILE),
            &self.attachments,
            &self.workspace_doc_id,
            target,
        )
    }

    /// Markdown export of the whole workspace or one page with its sub-pages (IO-11), as a ZIP
    /// whose folders are the page tree.
    pub fn export_markdown(
        &self,
        target: &Path,
        options: &MarkdownOptions,
    ) -> Result<MarkdownReport, CoreError> {
        export::write_markdown(
            &self.dir.join(DATABASE_FILE),
            &self.attachments,
            &self.workspace_doc_id,
            target,
            options,
        )
    }

    /// HTML export of the whole workspace or one page with its sub-pages (IO-13, D-147), as a ZIP
    /// laid out like the Markdown export, with an overview `index.html` at the top.
    pub fn export_html(
        &self,
        target: &Path,
        options: &HtmlOptions,
    ) -> Result<MarkdownReport, CoreError> {
        export::write_html(
            &self.dir.join(DATABASE_FILE),
            &self.attachments,
            &self.workspace_doc_id,
            target,
            options,
        )
    }

    /// Imports an export archive (IO-15). Only into a workspace without pages, so nothing existing
    /// is changed; ids stay as in the archive. All or nothing: attachment files are stored first,
    /// then every document, every attachment row and the page tree in one transaction.
    pub fn import_archive(&self, source: &Path) -> Result<ImportReport, CoreError> {
        let mut archive = ArchiveReader::open(source)?;
        let not_empty = || {
            CoreError::Export(
                "the workspace already has pages; import into an empty workspace".into(),
            )
        };
        {
            let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
            if !export::tree_is_empty(&update_log::load_doc(&reader, &self.workspace_doc_id)?) {
                return Err(not_empty());
            }
        }
        let mut documents = Vec::with_capacity(archive.contents.len());
        for (id, nodes) in &archive.contents {
            let update = match archive.page_maps.get(id) {
                Some(maps) => export::maps_update(maps, nodes)?,
                None => export::content_update(nodes)?,
            };
            documents.push((id.clone(), DocKind::Page, update));
        }
        for (id, collection) in &archive.collections {
            documents.push((
                id.clone(),
                DocKind::Database,
                export::maps_update(&collection.maps, &[])?,
            ));
        }
        for (id, canvas) in &archive.canvases {
            documents.push((id.clone(), DocKind::Canvas, export::canvas_update(canvas)?));
        }
        let manifest = archive.manifest.clone();
        for entry in &manifest.attachments {
            let bytes = archive.attachment(entry)?;
            self.attachments.put(&bytes)?;
        }
        let imported: Vec<String> = documents
            .iter()
            .map(|(id, _, _)| id.clone())
            .chain(manifest.records.iter().map(|entry| entry.id.clone()))
            .collect();
        let tree_id = self.workspace_doc_id.clone();
        let device = self.device_id.clone();
        let stored = manifest.clone();
        self.writer.run(move |conn| {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            let tree = update_log::load_doc(&tx, &tree_id)?;
            if !export::tree_is_empty(&tree) {
                return Err(not_empty());
            }
            let store = |id: &str, kind, update: &[u8]| -> Result<(), CoreError> {
                let taken = tx
                    .query_row("SELECT 1 FROM doc WHERE id = ?1", [id], |_| Ok(()))
                    .optional()?
                    .is_some();
                if taken {
                    return Err(CoreError::Export(format!("document {id} already exists")));
                }
                update_log::create_doc(&tx, id, kind)?;
                update_log::append_in(&tx, id, &[update.to_vec()], &device)?;
                Ok(())
            };
            for (id, kind, update) in &documents {
                store(id, *kind, update)?;
                if *kind == DocKind::Database {
                    collection::project_collection(&tx, id)?;
                }
            }
            // One by one: they are small, but there can be 100,000 of them. All in this transaction.
            for entry in &stored.records {
                let record = archive.record(entry)?;
                let update = export::maps_update(&record.maps, &record.content)?;
                store(&entry.id, DocKind::Page, &update)?;
                collection::project_record(&tx, &entry.id)?;
            }
            for entry in &stored.attachments {
                tx.execute(
                    "INSERT OR IGNORE INTO attachment (hash, size, mime, original_name, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5)",
                    rusqlite::params![
                        entry.hash,
                        i64::try_from(entry.size).unwrap_or(i64::MAX),
                        entry.mime,
                        entry.name,
                        entry.created_at
                    ],
                )?;
            }
            let change = export::tree_update(&tree, &stored)?;
            update_log::append_in(&tx, &tree_id, &[change], &device)?;
            tx.commit()?;
            Ok(())
        })?;
        // Page list and search index follow like after any save.
        self.indexer.changed(&self.workspace_doc_id);
        for id in &imported {
            self.indexer.changed(id);
        }
        Ok(ImportReport {
            pages: manifest.pages.len(),
            attachments: manifest.attachments.len(),
        })
    }
}
