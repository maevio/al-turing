//! Reading a mail with `mail-parser` (docs/MAIL.md §3): the head for the list, and on request the
//! whole mail with its text, its cleaned HTML and the list of attachments. Everything taken from a
//! mail is limited in length and freed of control characters before the interface sees it.

use std::collections::HashMap;

use base64::Engine;
use mail_parser::{MessageParser, MessagePart};
use serde::{Deserialize, Serialize};

use super::sanitize;
use super::{MailFailure, mail_error};
use crate::error::CoreError;
use crate::opening;

const MAX_SUBJECT: usize = 1_000;
const MAX_NAME: usize = 200;
const MAX_ADDRESS: usize = 320;
const MAX_PEOPLE: usize = 200;
const MAX_ID: usize = 1_000;
const MAX_REFERENCES: usize = 50;
const MAX_ATTACHMENTS: usize = 500;
/// The text of a mail beyond this is cut off; nobody reads that much in the reading pane.
const MAX_TEXT: usize = 2_000_000;
const MAX_HTML: usize = 5_000_000;
/// Images of the mail itself shown inline (docs/MAIL.md §3).
const MAX_INLINE_IMAGE: usize = 2 * 1024 * 1024;
const MAX_INLINE_TOTAL: usize = 10 * 1024 * 1024;
const INLINE_TYPES: &[&str] = &["png", "jpeg", "jpg", "gif", "webp"];

/// A sender or recipient.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Person {
    pub name: String,
    pub address: String,
}

/// What the list of a folder shows of a mail, read from its head.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Summary {
    pub subject: String,
    pub from: Option<Person>,
    pub to: Vec<Person>,
    pub cc: Vec<Person>,
    pub reply_to: Vec<Person>,
    /// Date the sender gave, in milliseconds; 0 if there is none.
    pub date: i64,
    pub message_id: String,
    pub in_reply_to: String,
    pub references: Vec<String>,
    /// The head says the mail has attachments (`multipart/mixed`); a guess until it is opened.
    pub attachments: bool,
}

/// An attachment as the interface lists it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentInfo {
    /// Position among the attachments of the mail; used to save it.
    pub index: usize,
    pub name: String,
    pub mime: String,
    pub size: usize,
    /// A file type that can run code when opened (D-65).
    pub risky: bool,
}

/// A whole mail for the reading pane.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageView {
    pub summary: Summary,
    /// The text of the mail (from its HTML if it has no text part).
    pub text: String,
    /// The cleaned HTML as a complete document for the mail's frame; `None` for text mails.
    pub html: Option<String>,
    /// Images from outside that were left out.
    pub blocked_images: usize,
    pub attachments: Vec<AttachmentInfo>,
}

/// Text from a mail as the interface may show it: no control characters (line breaks and tabs
/// only where `multiline`), at most `limit` characters.
fn clean_text(text: &str, limit: usize, multiline: bool) -> String {
    let mut out = String::with_capacity(text.len().min(limit));
    for c in text.chars().take(limit) {
        match c {
            '\n' | '\t' if multiline => out.push(c),
            '\r' if multiline => {}
            c if c.is_control() => out.push(' '),
            // Characters that turn the direction of text around can disguise a file name or link.
            '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' => {}
            c => out.push(c),
        }
    }
    if multiline {
        out
    } else {
        out.trim().to_owned()
    }
}

fn people(list: Option<mail_parser::AddressList<'_>>) -> Vec<Person> {
    let Some(list) = list else {
        return Vec::new();
    };
    list.mailboxes()
        .take(MAX_PEOPLE)
        .filter_map(|mailbox| {
            let address = clean_text(mailbox.address().unwrap_or(""), MAX_ADDRESS, false);
            let name = clean_text(mailbox.name().unwrap_or(""), MAX_NAME, false);
            (!address.is_empty() || !name.is_empty()).then_some(Person { name, address })
        })
        .collect()
}

/// A Message-ID as it may go into the head of a reply: without spaces and control characters.
fn clean_id(id: &str) -> String {
    let id: String = id
        .chars()
        .filter(|c| !c.is_whitespace() && !c.is_control())
        .take(MAX_ID)
        .collect();
    id.trim_start_matches('<').trim_end_matches('>').to_owned()
}

fn summary_of(message: &mail_parser::Message<'_>) -> Summary {
    let mixed = message.content_type().is_some_and(|kind| {
        kind.ctype().eq_ignore_ascii_case("multipart")
            && kind
                .subtype()
                .is_some_and(|sub| sub.eq_ignore_ascii_case("mixed"))
    });
    Summary {
        subject: clean_text(message.subject().unwrap_or(""), MAX_SUBJECT, false),
        from: people(message.from()).into_iter().next(),
        to: people(message.to()),
        cc: people(message.cc()),
        reply_to: people(message.reply_to()),
        date: message
            .date()
            .map_or(0, |date| date.to_timestamp().saturating_mul(1000)),
        message_id: message.message_id().map(clean_id).unwrap_or_default(),
        in_reply_to: message
            .in_reply_to()
            .and_then(|ids| ids.first().map(clean_id))
            .unwrap_or_default(),
        references: message
            .references()
            .map(|ids| {
                let skip = ids.len().saturating_sub(MAX_REFERENCES);
                ids.iter().skip(skip).map(clean_id).collect()
            })
            .unwrap_or_default(),
        attachments: mixed,
    }
}

/// The summary of a mail from its head (or the whole mail).
pub fn summary(raw: &[u8]) -> Summary {
    MessageParser::new()
        .parse(raw)
        .map(|message| summary_of(&message))
        .unwrap_or_default()
}

fn image_subtype(part: &MessagePart<'_>) -> Option<String> {
    let kind = part.content_type()?;
    if !kind.ctype().eq_ignore_ascii_case("image") {
        return None;
    }
    let subtype = kind.subtype()?.to_ascii_lowercase();
    INLINE_TYPES.contains(&subtype.as_str()).then_some(subtype)
}

/// The images of the mail with a Content-ID, as `data:` addresses for the cleaned HTML.
fn inline_images(message: &mail_parser::Message<'_>) -> HashMap<String, String> {
    let mut images = HashMap::new();
    let mut total = 0usize;
    for part in message.parts() {
        let (Some(id), Some(subtype)) = (part.content_id(), image_subtype(&part)) else {
            continue;
        };
        let size = part.decoded_len();
        if size > MAX_INLINE_IMAGE || total + size > MAX_INLINE_TOTAL {
            continue;
        }
        total += size;
        let data = base64::engine::general_purpose::STANDARD.encode(part.decoded());
        let id = id.trim().trim_start_matches('<').trim_end_matches('>');
        images.insert(id.to_owned(), format!("data:image/{subtype};base64,{data}"));
    }
    images
}

/// Whether a part is an image shown inside the HTML rather than a file to save.
fn is_embedded(part: &MessagePart<'_>, html: bool) -> bool {
    html && part.is_inline() && part.content_id().is_some() && image_subtype(part).is_some()
}

fn mime_of(part: &MessagePart<'_>) -> String {
    let mime = part.content_type().map_or_else(
        || "application/octet-stream".to_owned(),
        |kind| match kind.subtype() {
            Some(subtype) => format!("{}/{}", kind.ctype(), subtype),
            None => kind.ctype().to_owned(),
        },
    );
    clean_text(&mime.to_ascii_lowercase(), 100, false)
}

/// A name for saving an attachment: no folders, nothing the file system refuses.
fn attachment_name(part: &MessagePart<'_>, index: usize) -> String {
    let given = part.attachment_name().unwrap_or("");
    let fallback = if part.is_message() {
        format!("message-{}.eml", index + 1)
    } else {
        format!("attachment-{}", index + 1)
    };
    let base = given.rsplit(['/', '\\']).next().unwrap_or("");
    crate::export::file_name(&clean_text(base, 255, false), &fallback)
}

/// The whole mail for the reading pane.
pub fn view(raw: &[u8]) -> Result<MessageView, CoreError> {
    let message = MessageParser::new()
        .parse(raw)
        .ok_or_else(|| mail_error(MailFailure::Invalid, "the mail cannot be read"))?;
    let html_source = message
        .body_html(0)
        .filter(|_| message.html_body().len() > 0);
    let has_html = html_source.is_some()
        && message
            .html_body()
            .any(|part| part.is_content_type("text", "html"));
    let text = message
        .body_text(0)
        .map(|text| clean_text(&text, MAX_TEXT, true))
        .unwrap_or_default();
    let (html, blocked_images) = match html_source.filter(|_| has_html) {
        Some(source) => {
            let source: String = source.chars().take(MAX_HTML).collect();
            let cleaned = sanitize::clean(&source, inline_images(&message));
            (Some(cleaned.document), cleaned.blocked_images)
        }
        None => (None, 0),
    };
    let attachments = message
        .attachments()
        .enumerate()
        .take(MAX_ATTACHMENTS)
        .filter(|(_, part)| !is_embedded(part, has_html))
        .map(|(index, part)| {
            let name = attachment_name(&part, index);
            AttachmentInfo {
                index,
                risky: opening::is_risky(&name),
                mime: mime_of(&part),
                size: part.decoded_len(),
                name,
            }
        })
        .collect();
    Ok(MessageView {
        summary: summary_of(&message),
        text,
        html,
        blocked_images,
        attachments,
    })
}

/// Name and content of the attachment at `index` (as listed in [`MessageView::attachments`]).
pub fn attachment(raw: &[u8], index: usize) -> Result<(String, Vec<u8>), CoreError> {
    let message = MessageParser::new()
        .parse(raw)
        .ok_or_else(|| mail_error(MailFailure::Invalid, "the mail cannot be read"))?;
    let part = message
        .attachments()
        .nth(index)
        .filter(|_| index < MAX_ATTACHMENTS)
        .ok_or_else(|| mail_error(MailFailure::Gone, "the attachment is not in the mail"))?;
    Ok((attachment_name(&part, index), part.decoded().into_owned()))
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    const PLAIN: &[u8] = b"From: =?UTF-8?Q?J=C3=BCrgen_M=C3=BCller?= <juergen@example.org>\r\n\
To: Anna <anna@example.org>, bert@example.org\r\n\
Subject: =?UTF-8?B?R3LDvMOfZQ==?=\r\n\
Date: Sat, 14 Nov 2026 10:00:00 +0100\r\n\
Message-ID: <abc@example.org>\r\n\
In-Reply-To: <vorher@example.org>\r\n\
References: <erste@example.org> <vorher@example.org>\r\n\
Content-Type: text/plain; charset=utf-8\r\n\
\r\n\
Hallo Anna,\r\nbis morgen.\r\n";

    #[test]
    fn the_head_becomes_a_summary() {
        let summary = summary(PLAIN);
        assert_eq!(summary.subject, "Grüße");
        let from = summary.from.unwrap();
        assert_eq!(from.name, "Jürgen Müller");
        assert_eq!(from.address, "juergen@example.org");
        assert_eq!(summary.to.len(), 2);
        assert_eq!(summary.to[1].address, "bert@example.org");
        assert_eq!(summary.date, 1_794_646_800_000);
        assert_eq!(summary.message_id, "abc@example.org");
        assert_eq!(summary.in_reply_to, "vorher@example.org");
        assert_eq!(
            summary.references,
            ["erste@example.org", "vorher@example.org"]
        );
        assert!(!summary.attachments);
    }

    #[test]
    fn a_text_mail_is_shown_as_text() {
        let view = view(PLAIN).unwrap();
        assert_eq!(view.text, "Hallo Anna,\nbis morgen.\n");
        assert!(view.html.is_none());
        assert!(view.attachments.is_empty());
    }

    #[test]
    fn control_and_direction_characters_are_removed() {
        let raw = "Subject: Rechnung\u{202e}fdp.exe\u{7}\r\nFrom: a@example.org\r\n\r\nx";
        let summary = summary(raw.as_bytes());
        assert_eq!(summary.subject, "Rechnungfdp.exe");
    }

    const HTML_WITH_FILES: &[u8] = b"From: a@example.org\r\n\
Subject: Bericht\r\n\
Content-Type: multipart/mixed; boundary=\"aussen\"\r\n\
\r\n\
--aussen\r\n\
Content-Type: multipart/related; boundary=\"innen\"\r\n\
\r\n\
--innen\r\n\
Content-Type: text/html; charset=utf-8\r\n\
\r\n\
<p onclick=\"x()\">Siehe <img src=\"cid:logo@a\"> und <img src=\"https://t.example/p.gif\"></p>\r\n\
--innen\r\n\
Content-Type: image/png\r\n\
Content-ID: <logo@a>\r\n\
Content-Disposition: inline\r\n\
Content-Transfer-Encoding: base64\r\n\
\r\n\
iVBORw0KGgo=\r\n\
--innen--\r\n\
--aussen\r\n\
Content-Type: application/x-msdownload\r\n\
Content-Disposition: attachment; filename=\"../../Rechnung.exe\"\r\n\
Content-Transfer-Encoding: base64\r\n\
\r\n\
TVqQAA==\r\n\
--aussen--\r\n";

    #[test]
    fn html_is_cleaned_and_images_of_the_mail_are_embedded() {
        let view = view(HTML_WITH_FILES).unwrap();
        let html = view.html.unwrap();
        assert!(!html.contains("onclick"));
        assert!(!html.contains("t.example"));
        assert!(html.contains("data:image/png;base64,iVBORw0KGgo="));
        assert_eq!(view.blocked_images, 1);
        assert!(view.summary.attachments);
        assert!(view.text.contains("Siehe"));
    }

    #[test]
    fn attachments_are_listed_with_safe_names_and_can_be_saved() {
        let view = view(HTML_WITH_FILES).unwrap();
        assert_eq!(view.attachments.len(), 1, "the embedded logo is not a file");
        let file = &view.attachments[0];
        assert_eq!(file.name, "Rechnung.exe");
        assert!(file.risky);
        assert_eq!(file.mime, "application/x-msdownload");
        let (name, bytes) = attachment(HTML_WITH_FILES, file.index).unwrap();
        assert_eq!(name, "Rechnung.exe");
        assert_eq!(bytes, b"MZ\x90\x00");
        assert!(attachment(HTML_WITH_FILES, 99).is_err());
    }

    #[test]
    fn broken_input_does_not_panic() {
        for raw in [
            &b""[..],
            b"\xff\xfe\x00",
            b"Content-Type: multipart/mixed; boundary=x\r\n\r\n--x",
        ] {
            let _ = summary(raw);
            let _ = view(raw);
        }
    }
}
