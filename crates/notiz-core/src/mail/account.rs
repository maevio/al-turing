//! Mail accounts (docs/MAIL.md §1, §4): what an account is, how it is checked, and what the
//! interface gets to see of it. Accounts are stored in the vault of the password manager; the
//! password never goes back to the interface.

use serde::{Deserialize, Serialize};
use zeroize::{Zeroize, ZeroizeOnDrop};

use super::{MailFailure, mail_error};
use crate::error::CoreError;

/// Most accounts a vault takes: far beyond any real use, and it bounds the work.
pub const MAX_ACCOUNTS: usize = 50;
const MAX_TEXT: usize = 320;
const MAX_PASSWORD: usize = 1024;
const MAX_SIGNATURE: usize = 10_000;
const MAX_HOST: usize = 253;

/// How a connection is encrypted. There is deliberately no plain variant (D-115).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Security {
    /// TLS from the first byte (IMAP 993, SMTP 465).
    #[default]
    Tls,
    /// A plain start that must switch to TLS before anything else; refused if the server
    /// does not offer it.
    StartTls,
}

/// Where a server is reached.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, Zeroize)]
#[serde(rename_all = "camelCase", default)]
pub struct Server {
    pub host: String,
    pub port: u16,
    #[zeroize(skip)]
    pub security: Security,
}

/// An account as the vault holds it. No `Debug`: it carries the password.
#[derive(Clone, PartialEq, Eq, Default, Serialize, Deserialize, Zeroize, ZeroizeOnDrop)]
#[serde(rename_all = "camelCase")]
pub struct MailAccount {
    #[serde(default)]
    pub id: String,
    /// The name in the list of accounts, e.g. "Privat".
    #[serde(default)]
    pub name: String,
    /// The name recipients see next to the address.
    #[serde(default)]
    pub display_name: String,
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub imap: Server,
    #[serde(default)]
    pub smtp: Server,
    /// Appended below new mails, replies and forwards.
    #[serde(default)]
    pub signature: String,
    #[serde(default)]
    pub created_at: i64,
}

/// What the interface sees of an account: everything but the password.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountView {
    pub id: String,
    pub name: String,
    pub display_name: String,
    pub address: String,
    pub username: String,
    pub imap: Server,
    pub smtp: Server,
    pub signature: String,
}

/// An account as the interface hands it in for saving.
#[derive(Clone, Default, Deserialize, Zeroize, ZeroizeOnDrop)]
#[serde(rename_all = "camelCase")]
pub struct AccountDraft {
    /// `None` for a new account.
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub display_name: String,
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub username: String,
    /// `None` keeps the stored password of an existing account.
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub imap: Server,
    #[serde(default)]
    pub smtp: Server,
    #[serde(default)]
    pub signature: String,
}

impl MailAccount {
    pub fn view(&self) -> AccountView {
        AccountView {
            id: self.id.clone(),
            name: self.name.clone(),
            display_name: self.display_name.clone(),
            address: self.address.clone(),
            username: self.username.clone(),
            imap: self.imap.clone(),
            smtp: self.smtp.clone(),
            signature: self.signature.clone(),
        }
    }

    /// The account `draft` describes, on top of `existing` (same id) if there is one.
    pub fn from_draft(
        draft: &AccountDraft,
        existing: Option<&MailAccount>,
        new_id: String,
        now: i64,
    ) -> Result<MailAccount, CoreError> {
        let password = match (&draft.password, existing) {
            (Some(password), _) => password.clone(),
            (None, Some(existing)) => existing.password.clone(),
            (None, None) => return Err(invalid("a new account needs a password")),
        };
        let address = draft.address.trim().to_owned();
        let username = match draft.username.trim() {
            "" => address.clone(),
            name => name.to_owned(),
        };
        let name = match draft.name.trim() {
            "" => address.clone(),
            name => name.to_owned(),
        };
        let account = MailAccount {
            id: existing.map_or(new_id, |existing| existing.id.clone()),
            name,
            display_name: draft.display_name.trim().to_owned(),
            address,
            username,
            password,
            imap: clean_server(&draft.imap),
            smtp: clean_server(&draft.smtp),
            signature: draft.signature.clone(),
            created_at: existing.map_or(now, |existing| existing.created_at),
        };
        account.check()?;
        Ok(account)
    }

    /// Everything an account must fulfil before it is stored or used.
    pub fn check(&self) -> Result<(), CoreError> {
        if self.id.is_empty() || self.id.chars().count() > 100 {
            return Err(invalid("the account id is not valid"));
        }
        check_address(&self.address)?;
        for (text, what) in [
            (&self.name, "the name"),
            (&self.display_name, "the display name"),
            (&self.username, "the user name"),
        ] {
            if text.chars().count() > MAX_TEXT || text.chars().any(char::is_control) {
                return Err(invalid(&format!("{what} is not valid")));
            }
        }
        if self.username.is_empty() {
            return Err(invalid("the user name is missing"));
        }
        if self.password.is_empty() || self.password.len() > MAX_PASSWORD {
            return Err(invalid("the password is missing or too long"));
        }
        if self.password.contains(['\r', '\n', '\0']) {
            return Err(invalid("the password contains a line break"));
        }
        if self.signature.chars().count() > MAX_SIGNATURE {
            return Err(invalid("the signature is too long"));
        }
        check_server(&self.imap, "IMAP")?;
        check_server(&self.smtp, "SMTP")
    }
}

fn invalid(message: &str) -> CoreError {
    mail_error(MailFailure::Invalid, message)
}

fn clean_server(server: &Server) -> Server {
    Server {
        host: server
            .host
            .trim()
            .trim_end_matches('.')
            .to_ascii_lowercase(),
        port: server.port,
        security: server.security,
    }
}

/// A host name as DNS knows it: letters, digits, hyphens and dots (international names in
/// their `xn--` form). IP addresses are refused: certificates are issued for names.
pub fn check_host(host: &str) -> bool {
    let labels_ok = host.split('.').all(|label| {
        !label.is_empty()
            && label.len() <= 63
            && !label.starts_with('-')
            && !label.ends_with('-')
            && label
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    });
    let numeric = host
        .split('.')
        .all(|label| label.bytes().all(|byte| byte.is_ascii_digit()));
    !host.is_empty() && host.len() <= MAX_HOST && labels_ok && !numeric && host.contains('.')
}

fn check_server(server: &Server, what: &str) -> Result<(), CoreError> {
    if !check_host(&server.host) {
        return Err(invalid(&format!("the {what} server name is not valid")));
    }
    if server.port == 0 {
        return Err(invalid(&format!("the {what} port is not valid")));
    }
    Ok(())
}

/// A mail address with one `@`, something on both sides and nothing that could break a header.
pub fn check_address(address: &str) -> Result<(), CoreError> {
    let valid = address.len() <= MAX_TEXT
        && address.matches('@').count() == 1
        && !address.chars().any(|c| c.is_whitespace() || c.is_control())
        && !address.contains(['<', '>', ',', ';', '"', '(', ')', '[', ']', '\\'])
        && address
            .split_once('@')
            .is_some_and(|(local, domain)| !local.is_empty() && domain.contains('.'));
    if valid {
        Ok(())
    } else {
        Err(invalid("the mail address is not valid"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn draft() -> AccountDraft {
        AccountDraft {
            id: None,
            name: String::new(),
            display_name: " Ada Lovelace ".into(),
            address: " ada@example.org ".into(),
            username: String::new(),
            password: Some("app-password".into()),
            imap: Server {
                host: "IMAP.Example.org.".into(),
                port: 993,
                security: Security::Tls,
            },
            smtp: Server {
                host: "smtp.example.org".into(),
                port: 587,
                security: Security::StartTls,
            },
            signature: String::new(),
        }
    }

    #[test]
    fn a_draft_becomes_a_checked_account_with_sensible_defaults() {
        let account = MailAccount::from_draft(&draft(), None, "a1".into(), 5).expect("valid");
        assert_eq!(account.address, "ada@example.org");
        assert_eq!(account.username, "ada@example.org");
        assert_eq!(account.name, "ada@example.org");
        assert_eq!(account.display_name, "Ada Lovelace");
        assert_eq!(account.imap.host, "imap.example.org");
        assert_eq!(account.created_at, 5);
    }

    #[test]
    fn an_existing_account_keeps_id_password_and_creation_time() {
        let first = MailAccount::from_draft(&draft(), None, "a1".into(), 5).expect("valid");
        let mut change = draft();
        change.id = Some("a1".into());
        change.password = None;
        change.name = "Privat".into();
        let second =
            MailAccount::from_draft(&change, Some(&first), "other".into(), 9).expect("valid");
        assert_eq!(second.id, "a1");
        assert_eq!(second.password, "app-password");
        assert_eq!(second.created_at, 5);
        assert_eq!(second.name, "Privat");
    }

    #[test]
    fn invalid_input_is_refused() {
        let mut no_password = draft();
        no_password.password = None;
        assert!(MailAccount::from_draft(&no_password, None, "a".into(), 0).is_err());

        for host in [
            "",
            "localhost",
            "192.168.0.1",
            "bad host.de",
            "-x.de",
            "a..de",
        ] {
            let mut bad = draft();
            bad.imap.host = host.into();
            assert!(
                MailAccount::from_draft(&bad, None, "a".into(), 0).is_err(),
                "{host}"
            );
        }
        for address in ["ada", "a@b", "a@@b.de", "a b@c.de", "a@b.de\r\nBcc: x@y.de"] {
            let mut bad = draft();
            bad.address = address.into();
            assert!(
                MailAccount::from_draft(&bad, None, "a".into(), 0).is_err(),
                "{address}"
            );
        }
        let mut injected = draft();
        injected.password = Some("pw\r\nA2 DELETE INBOX".into());
        assert!(MailAccount::from_draft(&injected, None, "a".into(), 0).is_err());
        let mut no_port = draft();
        no_port.smtp.port = 0;
        assert!(MailAccount::from_draft(&no_port, None, "a".into(), 0).is_err());
    }

    #[test]
    fn the_view_has_no_password() {
        let account = MailAccount::from_draft(&draft(), None, "a1".into(), 5).expect("valid");
        let json = serde_json::to_string(&account.view()).expect("json");
        assert!(!json.contains("app-password"));
        assert!(!json.contains("password"));
    }
}
