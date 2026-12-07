//! Mail (M26, docs/MAIL.md, D-115): accounts, receiving over IMAP, sending over SMTP – only
//! ever through TLS – and an encrypted local store of what was fetched.
//!
//! - [`account`]: accounts as the vault holds them, and their checks
//! - [`tls`]: rustls with the system's trust store
//! - [`imap`], [`smtp`]: the two protocols
//! - [`parse`], [`sanitize`]: reading a mail and making its HTML harmless
//! - [`compose`]: building a mail to send
//! - [`cache`]: the encrypted store `mail/mail.sqlite`
//! - [`sync`]: bringing one folder of the store up to date
//! - [`utf7`]: folder names as IMAP writes them

pub mod account;
pub mod cache;
pub mod compose;
pub mod imap;
pub mod parse;
pub mod sanitize;
pub mod smtp;
pub mod sync;
pub mod tls;
pub mod utf7;

use crate::error::CoreError;

/// Folder of the mail store inside the workspace folder.
pub const MAIL_DIR: &str = "mail";

/// What went wrong with mail, so the interface can say what to do about it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MailFailure {
    /// The server cannot be reached or did not answer in time.
    Connect,
    /// The secure connection failed, e.g. an invalid certificate.
    Tls,
    /// The server does not offer STARTTLS where it is required.
    NoStartTls,
    /// User name or password were not accepted.
    Auth,
    /// The server refused a command.
    Server,
    /// A mail or an attachment is larger than allowed.
    TooLarge,
    /// The mail or folder is no longer there.
    Gone,
    /// The input is not valid (an address, a host name, …).
    Invalid,
}

pub(crate) fn mail_error(failure: MailFailure, message: &str) -> CoreError {
    CoreError::Mail {
        failure,
        message: message.to_owned(),
    }
}
