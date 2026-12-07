//! Building a mail to send (docs/MAIL.md §1) with `lettre`: plain text, attachments, the heads a
//! reply needs. The head carries nothing about the computer: no host name, no program name.

use std::str::FromStr;
use std::time::{Duration, SystemTime};

use lettre::Message;
use lettre::address::Envelope;
use lettre::message::header::{self, ContentType};
use lettre::message::{Attachment, Mailbox, MultiPart, SinglePart};
use serde::{Deserialize, Serialize};

use super::account::MailAccount;
use super::{MailFailure, mail_error};
use crate::error::CoreError;

/// Most recipients of one mail (To, Cc and Bcc together).
pub const MAX_RECIPIENTS: usize = 100;
/// Attachments of one mail together; most providers refuse larger mails.
pub const MAX_ATTACHMENT_BYTES: usize = 25 * 1024 * 1024;
const MAX_SUBJECT: usize = 1_000;
const MAX_TEXT: usize = 5_000_000;
const MAX_REFERENCES: usize = 50;

/// A mail as the interface writes it; also what a stored draft holds.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Draft {
    pub to: Vec<String>,
    pub cc: Vec<String>,
    pub bcc: Vec<String>,
    pub subject: String,
    pub text: String,
    /// Message-ID (without `<>`) of the mail this one answers; empty for a new mail.
    pub in_reply_to: String,
    pub references: Vec<String>,
}

/// A file to send along.
pub struct FileToSend {
    pub name: String,
    pub mime: String,
    pub bytes: Vec<u8>,
}

/// A mail ready to go.
pub struct Built {
    pub envelope: Envelope,
    /// What goes to the server: without the Bcc head, which would show the hidden recipients.
    pub wire: Vec<u8>,
    /// The copy for the "Sent" folder, with the Bcc head for the sender's own reference.
    pub copy: Vec<u8>,
    /// Message-ID without `<>`.
    pub message_id: String,
}

fn invalid(message: &str) -> CoreError {
    mail_error(MailFailure::Invalid, message)
}

fn single_line(text: &str, limit: usize) -> String {
    text.chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .take(limit)
        .collect::<String>()
        .trim()
        .to_owned()
}

fn mailboxes(list: &[String]) -> Result<Vec<Mailbox>, CoreError> {
    list.iter()
        .map(|entry| entry.trim())
        .filter(|entry| !entry.is_empty())
        .map(|entry| {
            if entry.chars().any(char::is_control) {
                return Err(invalid("a recipient is not a valid address"));
            }
            Mailbox::from_str(entry)
                .map_err(|_| invalid(&format!("not a valid address: {}", single_line(entry, 100))))
        })
        .collect()
}

/// A Message-ID for a head: `<…>` around an id without spaces, control characters or brackets.
fn bracketed(id: &str) -> Option<String> {
    let id = id.trim().trim_start_matches('<').trim_end_matches('>');
    let valid = !id.is_empty()
        && id.len() <= 1_000
        && id.contains('@')
        && !id
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || c == '<' || c == '>');
    valid.then(|| format!("<{id}>"))
}

/// The domain of the sender's address for the Message-ID, so the id says nothing about the
/// computer it was written on.
fn domain_of(address: &str) -> &str {
    address
        .rsplit_once('@')
        .map_or("localhost", |(_, domain)| domain)
}

fn file_name(name: &str, index: usize) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    crate::export::file_name(
        &single_line(base, 255),
        &format!("attachment-{}", index + 1),
    )
}

/// Builds the mail `draft` from `account`, with `files` attached, dated `now` (milliseconds).
pub fn build(
    account: &MailAccount,
    draft: &Draft,
    files: &[FileToSend],
    now: i64,
) -> Result<Built, CoreError> {
    let to = mailboxes(&draft.to)?;
    let cc = mailboxes(&draft.cc)?;
    let bcc = mailboxes(&draft.bcc)?;
    let count = to.len() + cc.len() + bcc.len();
    if count == 0 {
        return Err(invalid("the mail has no recipient"));
    }
    if count > MAX_RECIPIENTS {
        return Err(invalid("the mail has too many recipients"));
    }
    if draft.text.len() > MAX_TEXT {
        return Err(invalid("the text is too long"));
    }
    let total: usize = files.iter().map(|file| file.bytes.len()).sum();
    if total > MAX_ATTACHMENT_BYTES {
        return Err(mail_error(
            MailFailure::TooLarge,
            "the attachments are larger than 25 MB together",
        ));
    }

    let from = {
        let address = account
            .address
            .parse()
            .map_err(|_| invalid("the address of the account is not valid"))?;
        let name = single_line(&account.display_name, 200);
        Mailbox::new((!name.is_empty()).then_some(name), address)
    };
    let id = format!(
        "{}@{}",
        uuid::Uuid::now_v7().simple(),
        domain_of(&account.address)
    );
    let date = SystemTime::UNIX_EPOCH + Duration::from_millis(u64::try_from(now).unwrap_or(0));

    let mut builder = Message::builder()
        .from(from)
        .subject(single_line(&draft.subject, MAX_SUBJECT))
        .date(date)
        .message_id(Some(format!("<{id}>")))
        .keep_bcc();
    for mailbox in to {
        builder = builder.to(mailbox);
    }
    for mailbox in cc {
        builder = builder.cc(mailbox);
    }
    for mailbox in bcc {
        builder = builder.bcc(mailbox);
    }
    if let Some(answered) = bracketed(&draft.in_reply_to) {
        builder = builder.in_reply_to(answered);
    }
    let references: Vec<String> = draft
        .references
        .iter()
        .filter_map(|id| bracketed(id))
        .collect();
    let skip = references.len().saturating_sub(MAX_REFERENCES);
    if references.len() > skip {
        builder = builder.references(references[skip..].join(" "));
    }

    let text = SinglePart::plain(draft.text.clone());
    let built = if files.is_empty() {
        builder.singlepart(text)
    } else {
        let mut parts = MultiPart::mixed().singlepart(text);
        for (index, file) in files.iter().enumerate() {
            let kind = ContentType::parse(&file.mime).unwrap_or_else(|_| {
                ContentType::parse("application/octet-stream").unwrap_or(ContentType::TEXT_PLAIN)
            });
            parts = parts.singlepart(
                Attachment::new(file_name(&file.name, index)).body(file.bytes.clone(), kind),
            );
        }
        builder.multipart(parts)
    };
    let mut message =
        built.map_err(|error| invalid(&format!("the mail cannot be built: {error}")))?;
    let copy = message.formatted();
    message.headers_mut().remove::<header::Bcc>();
    Ok(Built {
        envelope: message.envelope().clone(),
        wire: message.formatted(),
        copy,
        message_id: id,
    })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;
    use crate::mail::parse;

    fn account() -> MailAccount {
        let mut account = MailAccount::default();
        account.id = "a1".into();
        account.address = "ich@example.org".into();
        account.display_name = "Ich Selbst".into();
        account
    }

    fn draft() -> Draft {
        Draft {
            to: vec!["Anna <anna@example.org>".into()],
            cc: vec![],
            bcc: vec!["geheim@example.org".into()],
            subject: "Grüße\r\nBcc: alle@example.org".into(),
            text: "Hallo Anna,\nbis morgen.".into(),
            in_reply_to: "vorher@example.org".into(),
            references: vec!["erste@example.org".into(), "kaputt id".into()],
        }
    }

    #[test]
    fn a_mail_is_built_without_a_trace_of_the_computer() {
        let built = build(&account(), &draft(), &[], 1_794_646_800_000).unwrap();
        let wire = String::from_utf8_lossy(&built.wire);
        assert!(built.message_id.ends_with("@example.org"));
        assert!(wire.contains(&format!("Message-ID: <{}>", built.message_id)));
        assert!(wire.contains("In-Reply-To: <vorher@example.org>"));
        assert!(wire.contains("References: <erste@example.org>"));
        assert!(!wire.contains("kaputt"));
        assert!(!wire.to_lowercase().contains("user-agent"));
        assert!(!wire.to_lowercase().contains("x-mailer"));

        let read = parse::summary(&built.wire);
        assert_eq!(read.subject, "Grüße  Bcc: alle@example.org");
        assert_eq!(read.from.unwrap().name, "Ich Selbst");
        assert_eq!(read.to[0].address, "anna@example.org");
        assert_eq!(read.date, 1_794_646_800_000);
    }

    #[test]
    fn hidden_recipients_stay_hidden_but_get_the_mail() {
        let built = build(&account(), &draft(), &[], 0).unwrap();
        let wire = String::from_utf8_lossy(&built.wire).to_lowercase();
        assert!(!wire.contains("geheim@example.org"));
        assert!(!wire.contains("\r\nbcc:"));
        assert!(String::from_utf8_lossy(&built.copy).contains("geheim@example.org"));
        let to: Vec<String> = built
            .envelope
            .to()
            .iter()
            .map(ToString::to_string)
            .collect();
        assert_eq!(to, ["anna@example.org", "geheim@example.org"]);
        assert_eq!(
            built.envelope.from().unwrap().to_string(),
            "ich@example.org"
        );
    }

    #[test]
    fn attachments_go_along_with_safe_names() {
        let files = [FileToSend {
            name: "../../Bericht.pdf".into(),
            mime: "application/pdf".into(),
            bytes: b"%PDF-1.7".to_vec(),
        }];
        let built = build(&account(), &draft(), &files, 0).unwrap();
        let view = parse::view(&built.wire).unwrap();
        assert_eq!(view.attachments.len(), 1);
        assert_eq!(view.attachments[0].name, "Bericht.pdf");
        assert_eq!(parse::attachment(&built.wire, 0).unwrap().1, b"%PDF-1.7");
        assert!(view.text.contains("Hallo Anna"));
    }

    #[test]
    fn invalid_mails_are_refused() {
        let mut empty = draft();
        empty.to.clear();
        empty.bcc.clear();
        assert!(build(&account(), &empty, &[], 0).is_err());

        let mut broken = draft();
        broken.to = vec!["kein-at".into()];
        assert!(build(&account(), &broken, &[], 0).is_err());

        let mut many = draft();
        many.to = (0..=MAX_RECIPIENTS)
            .map(|i| format!("r{i}@example.org"))
            .collect();
        assert!(build(&account(), &many, &[], 0).is_err());

        let large = [FileToSend {
            name: "gross.bin".into(),
            mime: "application/octet-stream".into(),
            bytes: vec![0; MAX_ATTACHMENT_BYTES + 1],
        }];
        assert!(build(&account(), &draft(), &large, 0).is_err());
    }
}
