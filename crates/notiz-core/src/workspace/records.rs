//! Records of collections (databases): creating, editing, trashing, views, CSV and templates.

use std::path::Path;

use crate::collection;
use crate::db;
use crate::error::CoreError;

use super::{DATABASE_FILE, Workspace};

impl Workspace {
    /// Creates records with these titles in a collection (DB-01, D-69).
    pub fn create_records(
        &self,
        collection_id: &str,
        titles: Vec<String>,
    ) -> Result<Vec<collection::RecordRow>, CoreError> {
        let (collection, device) = (collection_id.to_owned(), self.device_id.clone());
        let rows = self.writer.run(move |conn| {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            let rows =
                collection::create_records(&tx, &collection, &titles, &device, db::now_ms())?;
            tx.commit()?;
            Ok(rows)
        })?;
        for row in &rows {
            self.indexer.changed(&row.id);
        }
        Ok(rows)
    }

    /// A new, empty record template in a collection (TPL-02, D-109).
    pub fn create_record_template(
        &self,
        collection_id: &str,
        title: &str,
    ) -> Result<collection::RecordRow, CoreError> {
        let (collection, title, device) = (
            collection_id.to_owned(),
            title.to_owned(),
            self.device_id.clone(),
        );
        let row = self.writer.run(move |conn| {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            let row = collection::create_template(&tx, &collection, &title, &device, db::now_ms())?;
            tx.commit()?;
            Ok(row)
        })?;
        self.indexer.changed(&row.id);
        Ok(row)
    }

    /// Copies a record or template as a new record or template, in one transaction (D-109).
    pub fn copy_record(
        &self,
        source_id: &str,
        copy: collection::RecordCopy,
    ) -> Result<collection::RecordRow, CoreError> {
        let (source, device) = (source_id.to_owned(), self.device_id.clone());
        let row = self.writer.run(move |conn| {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            let row = collection::copy_record(&tx, &source, &copy, &device, db::now_ms())?;
            tx.commit()?;
            Ok(row)
        })?;
        self.indexer.changed(&row.id);
        Ok(row)
    }

    /// Copies the records and templates of a collection into its duplicate, in one transaction
    /// (NAV-14, D-133).
    pub fn copy_records_into(
        &self,
        source_collection_id: &str,
        target_collection_id: &str,
    ) -> Result<Vec<collection::CopiedRecord>, CoreError> {
        let (source, target, device) = (
            source_collection_id.to_owned(),
            target_collection_id.to_owned(),
            self.device_id.clone(),
        );
        let copies = self.writer.run(move |conn| {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            let copies =
                collection::copy_records_into(&tx, &source, &target, &device, db::now_ms())?;
            tx.commit()?;
            Ok(copies)
        })?;
        for copy in &copies {
            self.indexer.changed(&copy.id);
        }
        Ok(copies)
    }

    /// The record templates of a collection in use, the oldest first.
    pub fn record_templates(
        &self,
        collection_id: &str,
    ) -> Result<Vec<collection::RecordRow>, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        collection::record_templates(&reader, collection_id)
    }

    /// Renames a record; returns the title before (for undo).
    pub fn set_record_title(&self, record_id: &str, title: &str) -> Result<String, CoreError> {
        let (id, title, device) = (
            record_id.to_owned(),
            title.to_owned(),
            self.device_id.clone(),
        );
        let previous = self.writer.run(move |conn| {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            let previous = collection::set_title(&tx, &id, &title, &device)?;
            tx.commit()?;
            Ok(previous)
        })?;
        self.indexer.changed(record_id);
        Ok(previous)
    }

    /// Gives a record a cover (ED-35), moves it, or (`None`) takes it away; returns the cover before
    /// (for undo).
    pub fn set_record_cover(
        &self,
        record_id: &str,
        cover: Option<collection::RecordCover>,
    ) -> Result<Option<collection::RecordCover>, CoreError> {
        let (id, device) = (record_id.to_owned(), self.device_id.clone());
        let previous = self.writer.run(move |conn| {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            let previous = collection::set_cover(&tx, &id, cover.as_ref(), &device)?;
            tx.commit()?;
            Ok(previous)
        })?;
        self.indexer.changed(record_id);
        Ok(previous)
    }

    /// Puts records into the trash or takes them out again, as one change.
    pub fn trash_records(&self, record_ids: Vec<String>, trashed: bool) -> Result<(), CoreError> {
        let device = self.device_id.clone();
        let changed = record_ids.clone();
        self.writer.run(move |conn| {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            let at = trashed.then(db::now_ms);
            collection::set_trashed(&tx, &record_ids, at, &device)?;
            tx.commit()?;
            Ok(())
        })?;
        for id in &changed {
            self.indexer.changed(id);
        }
        Ok(())
    }

    /// Deletes records from the trash for good, after the confirmation in the app.
    pub fn delete_records_forever(&self, record_ids: Vec<String>) -> Result<(), CoreError> {
        let device = self.device_id.clone();
        let changed = record_ids.clone();
        self.writer.run(move |conn| {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            collection::delete_forever(&tx, &record_ids, db::now_ms(), &device)?;
            tx.commit()?;
            Ok(())
        })?;
        for id in &changed {
            self.indexer.changed(id);
        }
        Ok(())
    }

    /// A collection or one of its views as CSV (IO-12), written atomically to `target`; returns how
    /// many records it holds.
    pub fn export_csv(
        &self,
        collection_id: &str,
        query: &collection::ViewQuery,
        fields: &[String],
        headers: &collection::csv::CsvHeaders,
        target: &Path,
    ) -> Result<usize, CoreError> {
        // Its own connection: a large export must not hold up the app's reading.
        let conn = db::open_reader(&self.dir.join(DATABASE_FILE))?;
        let (text, records) =
            collection::csv::export(&conn, collection_id, query, fields, headers)?;
        crate::atomic::write(target, text.as_bytes())?;
        Ok(records)
    }

    /// Creates a record per row of a CSV file, all or nothing (IO-06).
    pub fn import_csv(
        &self,
        collection_id: &str,
        csv: collection::csv::ParsedCsv,
        mappings: Vec<collection::csv::CsvMapping>,
    ) -> Result<collection::csv::CsvImportReport, CoreError> {
        let (id, device) = (collection_id.to_owned(), self.device_id.clone());
        let report = self.writer.run(move |conn| {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            let report = collection::csv::import(&tx, &id, &csv, &mappings, &device, db::now_ms())?;
            tx.commit()?;
            Ok(report)
        })?;
        for record in &report.created {
            self.indexer.changed(record);
        }
        Ok(report)
    }

    /// One record by its id, to open it as a page (DB-32).
    pub fn record_info(&self, id: &str) -> Result<Option<collection::RecordRow>, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        collection::record_info(&reader, id)
    }

    /// Records in use whose title contains the text, for links.
    pub fn find_records(
        &self,
        text: &str,
        limit: usize,
    ) -> Result<Vec<collection::RecordRow>, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        collection::find_records(&reader, text, limit)
    }

    /// The records in the trash of any collection, the most recently trashed first.
    pub fn trashed_records(&self, limit: usize) -> Result<Vec<collection::RecordRow>, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        collection::trashed_records(&reader, limit)
    }

    /// The records of a collection, oldest first; the trashed ones or the others.
    pub fn records(
        &self,
        collection_id: &str,
        trashed: bool,
    ) -> Result<Vec<collection::RecordRow>, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        collection::records(&reader, collection_id, trashed)
    }

    /// One range of a view, and how many records it has in all (DB-18, BH-BIG-07).
    pub fn query_view(
        &self,
        collection_id: &str,
        query: &collection::ViewQuery,
        offset: usize,
        limit: usize,
    ) -> Result<collection::ViewPage, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        collection::query_view(&reader, collection_id, query, offset, limit)
    }

    /// Where a record stands in a view; `None` if the view does not show it.
    pub fn record_position(
        &self,
        collection_id: &str,
        query: &collection::ViewQuery,
        record_id: &str,
    ) -> Result<Option<usize>, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        collection::record_position(&reader, collection_id, query, record_id)
    }

    /// What one column of a view adds up to (DB-30).
    pub fn summarize_column(
        &self,
        collection_id: &str,
        query: &collection::ViewQuery,
        field: &str,
    ) -> Result<collection::ColumnSummary, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        collection::summarize_column(&reader, collection_id, query, field)
    }

    /// Sets (or with `None` clears) one value of a record; returns the value before, for undo.
    pub fn set_record_value(
        &self,
        record_id: &str,
        property_id: &str,
        value: Option<collection::Value>,
    ) -> Result<Option<collection::Value>, CoreError> {
        let (id, property, device) = (
            record_id.to_owned(),
            property_id.to_owned(),
            self.device_id.clone(),
        );
        let written = self.writer.run(move |conn| {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            let written = collection::set_value(&tx, &id, &property, value.as_ref(), &device)?;
            tx.commit()?;
            Ok(written)
        })?;
        for id in &written.changed {
            self.indexer.changed(id);
        }
        Ok(written.previous)
    }

    /// What changing a property's type would do to its values (DB-33).
    pub fn type_change_preview(
        &self,
        collection_id: &str,
        property_id: &str,
        new_type: &str,
    ) -> Result<collection::TypeChangePreview, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        collection::type_change_preview(&reader, collection_id, property_id, new_type)
    }

    /// Brings the schema projection of a collection up to date right now, instead of when the
    /// background indexer gets to it: the frontend edits the schema and shows values converted
    /// by it right after.
    pub fn refresh_collection(&self, collection_id: &str) -> Result<(), CoreError> {
        let id = collection_id.to_owned();
        self.writer.run(move |conn| {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            collection::project_collection(&tx, &id)?;
            tx.commit()?;
            Ok(())
        })
    }

    /// Rebuilds the projections of collections and records from their documents (D-08).
    pub fn rebuild_collections(&self) -> Result<(), CoreError> {
        self.writer.run(|conn| {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            collection::rebuild(&tx)?;
            tx.commit()?;
            Ok(())
        })
    }
}
