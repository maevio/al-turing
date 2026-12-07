//! Error types of the core. Messages are English; the UI maps them to translated texts.

/// Everything that can go wrong in the core (database, files, documents).
#[derive(Debug, thiserror::Error)]
pub enum CoreError {
    #[error("database error: {0}")]
    Sqlite(#[from] rusqlite::Error),

    /// A safety setting (D-09) did not take effect, e.g. WAL on an unsuitable file system.
    #[error("database setting {name} could not be applied (expected {expected}, got {actual})")]
    PragmaNotApplied {
        name: &'static str,
        expected: String,
        actual: String,
    },

    /// The file was written by a newer app version; opening it could damage data.
    #[error(
        "the workspace was created by a newer app version (schema {found}, this app supports up to {supported})"
    )]
    SchemaTooNew { found: i64, supported: i64 },

    #[error("file error: {0}")]
    Io(#[from] std::io::Error),

    /// Not a valid SHA-256 hex string; never used to build a path.
    #[error("invalid attachment id {0:?}")]
    InvalidAttachmentId(String),

    /// The file content no longer matches its hash (bit rot, tampering, partial copy).
    #[error("attachment {0} is damaged")]
    CorruptAttachment(String),

    #[error("attachment {0} not found")]
    AttachmentNotFound(String),

    /// The workspace database failed its integrity check; it must not be written to.
    #[error("the workspace database is damaged: {0}")]
    DatabaseDamaged(String),

    /// A backup file or the backup list is incomplete or damaged; it is never used for restoring.
    #[error("backup {0} is damaged")]
    CorruptBackup(String),

    /// The integrity check at start could not run; writes stay refused until the next start.
    #[error("the database could not be checked: {0}")]
    IntegrityCheck(String),

    /// Another app instance has this workspace open (BH-SAVE-10).
    #[error("the workspace is already open in another window or app instance")]
    WorkspaceInUse,

    /// The user cancelled an import; nothing of it is visible. Never shown as an error.
    #[error("the import was cancelled")]
    ImportCancelled,

    /// The writer thread has stopped (shut down or crashed); nothing was written.
    #[error("the database writer is not running")]
    WriterStopped,

    /// The bytes are not a valid CRDT update; they were not stored.
    #[error("invalid document update: {0}")]
    InvalidUpdate(String),

    /// Updates for a document that was never created.
    #[error("unknown document {0}")]
    UnknownDocument(String),

    /// An export archive could not be written or read; nothing was imported.
    #[error("export archive: {0}")]
    Export(String),

    /// Another program replaced or removed the database file while the app had it open.
    #[error("outside change: {0}")]
    OutsideChange(String),

    /// The device settings could not be read or written.
    #[error("settings: {0}")]
    Settings(String),

    /// A calendar file that cannot be used (M19-5): not a calendar, too large, gone.
    #[error("calendar: {0}")]
    Calendar(String),

    /// Moving the workspace to another folder was not possible; the old place stays in use.
    #[error("moving the workspace: {0}")]
    Relocate(String),

    /// The document has no version with this id.
    #[error("unknown version {0}")]
    UnknownVersion(i64),

    /// ENIGMA: the master password does not open the vault.
    #[error("wrong master password")]
    VaultWrongPassword,

    /// ENIGMA: no vault is unlocked (never unlocked, locked by hand or after the idle time).
    #[error("the vault is locked")]
    VaultLocked,

    /// ENIGMA: the vault file is damaged or not a vault. It is never treated as empty or replaced.
    #[error("the vault is damaged: {0}")]
    VaultDamaged(String),

    /// ENIGMA: the vault was written by a newer app version; it is neither opened nor replaced.
    #[error(
        "the vault was written by a newer app version (format {found}, this app supports up to {supported})"
    )]
    VaultTooNew { found: u32, supported: u32 },

    /// ENIGMA: another program changed the vault file since the app read it; nothing was written.
    #[error("the vault file was changed by another program")]
    VaultChangedOutside,

    /// ENIGMA: a request that cannot be carried out (a vault exists already, unknown entry, ...).
    #[error("vault: {0}")]
    Vault(String),

    /// Mail (docs/MAIL.md): connecting, logging in, fetching, sending, the mail store.
    #[error("mail: {message}")]
    Mail {
        failure: crate::mail::MailFailure,
        message: String,
    },

    /// A migration failed; its transaction was rolled back and the file is unchanged.
    #[error("migration {version} failed: {source}")]
    Migration {
        version: i64,
        #[source]
        source: rusqlite::Error,
    },
}

/// Coarse categories the UI turns into a clear message with a remedy (BH-SAVE-05).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ErrorKind {
    /// No space left (disk or database size limit).
    DiskFull,
    /// The file or folder is read-only or access was denied.
    PermissionDenied,
    /// Another process holds the database (e.g. a second app instance).
    Locked,
    /// The database or a file is damaged.
    Damaged,
    /// The workspace needs a newer app version.
    NewerVersion,
    /// ENIGMA: the master password was wrong.
    WrongPassword,
    /// ENIGMA: the vault is locked.
    VaultLocked,
    /// ENIGMA: the vault file changed outside the app.
    VaultChanged,
    /// Mail: the server did not accept user name and password.
    MailAuth,
    /// Mail: no secure connection (invalid certificate, no STARTTLS).
    MailTls,
    /// Mail: the server cannot be reached or did not answer.
    MailConnect,
    /// Mail: the server refused a command.
    MailServer,
    Other,
}

impl CoreError {
    pub fn kind(&self) -> ErrorKind {
        use rusqlite::ffi::ErrorCode;
        match self {
            CoreError::Sqlite(rusqlite::Error::SqliteFailure(error, _))
            | CoreError::Migration {
                source: rusqlite::Error::SqliteFailure(error, _),
                ..
            } => match error.code {
                ErrorCode::DiskFull => ErrorKind::DiskFull,
                ErrorCode::ReadOnly | ErrorCode::PermissionDenied | ErrorCode::CannotOpen => {
                    ErrorKind::PermissionDenied
                }
                ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked => ErrorKind::Locked,
                ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase => ErrorKind::Damaged,
                _ => ErrorKind::Other,
            },
            CoreError::Io(error) => match error.kind() {
                std::io::ErrorKind::StorageFull | std::io::ErrorKind::QuotaExceeded => {
                    ErrorKind::DiskFull
                }
                std::io::ErrorKind::PermissionDenied | std::io::ErrorKind::ReadOnlyFilesystem => {
                    ErrorKind::PermissionDenied
                }
                _ => ErrorKind::Other,
            },
            CoreError::DatabaseDamaged(_)
            | CoreError::CorruptAttachment(_)
            | CoreError::CorruptBackup(_) => ErrorKind::Damaged,
            CoreError::SchemaTooNew { .. } | CoreError::VaultTooNew { .. } => {
                ErrorKind::NewerVersion
            }
            CoreError::VaultDamaged(_) => ErrorKind::Damaged,
            CoreError::VaultWrongPassword => ErrorKind::WrongPassword,
            CoreError::VaultLocked => ErrorKind::VaultLocked,
            CoreError::VaultChangedOutside => ErrorKind::VaultChanged,
            CoreError::WorkspaceInUse => ErrorKind::Locked,
            CoreError::Mail { failure, .. } => {
                use crate::mail::MailFailure;
                match failure {
                    MailFailure::Auth => ErrorKind::MailAuth,
                    MailFailure::Tls | MailFailure::NoStartTls => ErrorKind::MailTls,
                    MailFailure::Connect => ErrorKind::MailConnect,
                    MailFailure::Server => ErrorKind::MailServer,
                    MailFailure::TooLarge | MailFailure::Gone | MailFailure::Invalid => {
                        ErrorKind::Other
                    }
                }
            }
            _ => ErrorKind::Other,
        }
    }
}
