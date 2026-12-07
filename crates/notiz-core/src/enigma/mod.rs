//! ENIGMA, the password manager (M23, docs/ENIGMA.md): an encrypted vault that belongs to a
//! workspace but lies apart from pages, search, versions and exports.
//!
//! - [`crypto`]: keys and authenticated encryption (audited crates only)
//! - [`format`]: the vault file
//! - [`model`]: entries, settings and what the interface sees of them
//! - [`store`]: reading and writing the file, earlier states, backups
//! - [`session`]: an unlocked vault
//! - [`generator`], [`strength`], [`totp`]: passwords and one-time codes
//! - [`transfer`]: taking in entries from CSV files

pub mod crypto;
pub mod format;
pub mod generator;
pub mod model;
pub mod session;
pub mod store;
pub mod strength;
pub mod totp;
pub mod transfer;

pub use crypto::KdfParams;
pub use generator::GeneratorOptions;
pub use model::{EntryDetail, EntryDraft, EntrySummary, MergeCount, VaultSettings};
pub use session::Session;
pub use store::VaultStore;
