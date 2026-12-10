//! Core of the note app: storage, CRDT handling, search, backups and export.
//!
//! This crate must not depend on Tauri (D-12), so it can be tested quickly with `cargo test`
//! and reused later by a sync server or command-line tools.

pub mod app_folder;
pub mod atomic;
pub mod attachments;
pub mod backlinks;
pub mod backup;
pub mod calendar;
pub mod calendar_sources;
pub mod canvas;
pub mod cleanup;
pub mod collection;
pub mod crdt_text;
pub mod db;
pub mod enigma;
pub mod error;
pub mod export;
pub mod ics;
pub mod import;
pub mod indexer;
pub mod integrity;
pub mod inventory;
pub mod journal;
pub mod location;
pub mod mail;
pub mod markers;
pub mod migrations;
pub mod opening;
pub mod previews;
pub mod profile;
pub mod projection;
pub mod recent;
pub mod recovery;
pub mod relocate;
pub mod salvage;
pub mod search;
pub mod search_filter;
pub mod search_text;
pub mod settings;
pub mod snapshot;
pub mod sort_key;
pub mod tags;
pub mod text_order;
pub mod update_log;
pub mod versioner;
pub mod watch;
pub mod workspace;
pub mod writer;

pub use error::{CoreError, ErrorKind};
pub use writer::{Writer, WriterThread};

/// Version of the core crate, shown in the app's about information.
pub fn version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_is_not_empty() {
        assert!(!version().is_empty());
    }
}
