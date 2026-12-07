//! Receiving over IMAP (docs/MAIL.md §1, §2) with `async-imap`, always through TLS
//! ([`super::tls`]). Every step has a time limit; what a server sends is bounded before it is
//! kept.

use std::collections::HashSet;
use std::time::Duration;

use async_imap::types::{Fetch, Flag, NameAttribute};
use futures_util::TryStreamExt;
use serde::{Deserialize, Serialize};
use tokio::net::TcpStream;
use tokio_rustls::client::TlsStream;
use zeroize::Zeroizing;

use super::account::{MailAccount, Security};
use super::tls::{self, Trust};
use super::{MailFailure, mail_error, utf7};
use crate::error::CoreError;

/// Longest wait for one answer of the server.
pub const ANSWER_TIMEOUT: Duration = Duration::from_secs(60);
/// Largest mail that is downloaded (50 MiB).
pub const MAX_MESSAGE_BYTES: u32 = 50 * 1024 * 1024;
/// Header bytes kept per mail; real headers stay far below.
const MAX_HEADER_BYTES: usize = 256 * 1024;
const MAX_FOLDERS: usize = 1000;
/// UIDs per command, so command lines stay short.
const UIDS_PER_COMMAND: usize = 200;

type Stream = TlsStream<TcpStream>;

/// What a folder is for, from the server's special-use marks (RFC 6154) or its usual name.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    Inbox,
    Sent,
    Drafts,
    Trash,
    Junk,
    Archive,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Role::Inbox => "inbox",
            Role::Sent => "sent",
            Role::Drafts => "drafts",
            Role::Trash => "trash",
            Role::Junk => "junk",
            Role::Archive => "archive",
        }
    }

    pub fn parse(text: &str) -> Option<Role> {
        [
            Role::Inbox,
            Role::Sent,
            Role::Drafts,
            Role::Trash,
            Role::Junk,
            Role::Archive,
        ]
        .into_iter()
        .find(|role| role.as_str() == text)
    }
}

/// Flags of a mail as bits.
pub mod flags {
    pub const SEEN: u8 = 1;
    pub const ANSWERED: u8 = 2;
    pub const FLAGGED: u8 = 4;
    pub const DELETED: u8 = 8;
    pub const DRAFT: u8 = 16;
}

/// A folder on the server.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteFolder {
    /// The name as the server knows it (modified UTF-7); used for every command.
    pub name: String,
    /// The name to show, decoded.
    pub label: String,
    pub delimiter: Option<String>,
    pub role: Option<Role>,
    pub selectable: bool,
}

/// A selected folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Selected {
    pub uid_validity: u32,
    pub exists: u32,
}

/// The head of a mail as fetched.
#[derive(Debug, Clone)]
pub struct RemoteHeader {
    pub uid: u32,
    pub flags: u8,
    /// When the server received it, in ms since 1970.
    pub received: i64,
    pub size: u32,
    pub header: Vec<u8>,
}

/// A logged-in connection.
pub struct Imap {
    session: async_imap::Session<Stream>,
    can_move: bool,
    uidplus: bool,
    selected: Option<String>,
}

fn connect_failure(error: impl std::fmt::Display) -> CoreError {
    mail_error(MailFailure::Connect, &format!("connection lost: {error}"))
}

fn imap_error(error: async_imap::error::Error) -> CoreError {
    use async_imap::error::Error;
    match error {
        Error::Io(error) => connect_failure(error),
        Error::ConnectionLost => connect_failure("the server closed the connection"),
        Error::No(text) | Error::Bad(text) => mail_error(
            MailFailure::Server,
            &format!("the server refused: {}", short(&text)),
        ),
        Error::Validate(_) => mail_error(MailFailure::Invalid, "a name contains a line break"),
        other => mail_error(
            MailFailure::Server,
            &format!("unexpected answer: {}", short(&other.to_string())),
        ),
    }
}

/// A server's text, cut to a length that fits a message.
fn short(text: &str) -> String {
    text.chars().filter(|c| !c.is_control()).take(200).collect()
}

/// Runs one step with the time limit for answers.
async fn timed<T>(
    step: impl Future<Output = Result<T, async_imap::error::Error>>,
) -> Result<T, CoreError> {
    match tokio::time::timeout(ANSWER_TIMEOUT, step).await {
        Ok(result) => result.map_err(imap_error),
        Err(_) => Err(mail_error(
            MailFailure::Connect,
            "the server did not answer in time",
        )),
    }
}

async fn greeting<T>(client: &mut async_imap::Client<T>) -> Result<(), CoreError>
where
    T: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + std::fmt::Debug + Send,
{
    match tokio::time::timeout(ANSWER_TIMEOUT, client.read_response()).await {
        Ok(Ok(Some(_))) => Ok(()),
        Ok(Ok(None)) => Err(connect_failure("the server closed the connection")),
        Ok(Err(error)) => Err(connect_failure(error)),
        Err(_) => Err(mail_error(
            MailFailure::Connect,
            "the server did not greet in time",
        )),
    }
}

/// SASL PLAIN for passwords outside ASCII, which `LOGIN` cannot carry reliably.
struct Plain {
    response: Zeroizing<Vec<u8>>,
}

impl async_imap::Authenticator for Plain {
    type Response = Zeroizing<Vec<u8>>;

    fn process(&mut self, _challenge: &[u8]) -> Self::Response {
        self.response.clone()
    }
}

/// A sequence set like `3:5,9` for sorted, distinct UIDs.
fn sequence_set(uids: &[u32]) -> String {
    let mut parts: Vec<String> = Vec::new();
    let mut index = 0;
    while index < uids.len() {
        let start = uids[index];
        let mut end = start;
        while index + 1 < uids.len() && uids[index + 1] == end + 1 {
            index += 1;
            end = uids[index];
        }
        parts.push(if start == end {
            start.to_string()
        } else {
            format!("{start}:{end}")
        });
        index += 1;
    }
    parts.join(",")
}

fn sorted(uids: &[u32]) -> Vec<u32> {
    let mut sorted: Vec<u32> = uids.iter().copied().filter(|uid| *uid > 0).collect();
    sorted.sort_unstable();
    sorted.dedup();
    sorted
}

fn flag_bits<'a>(flags: impl Iterator<Item = Flag<'a>>) -> u8 {
    flags.fold(0, |bits, flag| {
        bits | match flag {
            Flag::Seen => flags::SEEN,
            Flag::Answered => flags::ANSWERED,
            Flag::Flagged => flags::FLAGGED,
            Flag::Deleted => flags::DELETED,
            Flag::Draft => flags::DRAFT,
            _ => 0,
        }
    })
}

/// The IMAP name of a flag that can be set from the interface.
fn flag_name(flag: u8) -> Result<&'static str, CoreError> {
    match flag {
        flags::SEEN => Ok("\\Seen"),
        flags::ANSWERED => Ok("\\Answered"),
        flags::FLAGGED => Ok("\\Flagged"),
        _ => Err(mail_error(MailFailure::Invalid, "this flag cannot be set")),
    }
}

/// Usual names of special folders on servers without special-use marks.
fn role_by_name(label: &str) -> Option<Role> {
    let last = label
        .rsplit(['/', '.'])
        .next()
        .unwrap_or(label)
        .to_lowercase();
    match last.as_str() {
        "sent" | "sent items" | "sent messages" | "sent mail" | "gesendet"
        | "gesendete objekte" | "gesendete elemente" => Some(Role::Sent),
        "drafts" | "draft" | "entwürfe" | "entwurf" => Some(Role::Drafts),
        "trash"
        | "deleted"
        | "deleted items"
        | "deleted messages"
        | "papierkorb"
        | "gelöscht"
        | "gelöschte objekte"
        | "gelöschte elemente" => Some(Role::Trash),
        "spam" | "junk" | "junk e-mail" | "junk-e-mail" | "bulk" => Some(Role::Junk),
        "archive" | "archiv" => Some(Role::Archive),
        _ => None,
    }
}

fn role_of(name: &str, label: &str, attributes: &[NameAttribute<'_>]) -> Option<Role> {
    if name.eq_ignore_ascii_case("INBOX") {
        return Some(Role::Inbox);
    }
    attributes
        .iter()
        .find_map(|attribute| match attribute {
            NameAttribute::Sent => Some(Role::Sent),
            NameAttribute::Drafts => Some(Role::Drafts),
            NameAttribute::Trash => Some(Role::Trash),
            NameAttribute::Junk => Some(Role::Junk),
            NameAttribute::Archive => Some(Role::Archive),
            _ => None,
        })
        .or_else(|| role_by_name(label))
}

/// Keeps one folder per role: the server's mark wins over a name, the first over later ones.
fn unique_roles(folders: &mut [RemoteFolder], marked: &HashSet<String>) {
    let mut taken: HashSet<Role> = HashSet::new();
    for pass_marked in [true, false] {
        for folder in folders.iter_mut() {
            let Some(role) = folder.role else { continue };
            if marked.contains(&folder.name) != pass_marked {
                continue;
            }
            if !taken.insert(role) {
                folder.role = None;
            }
        }
    }
}

fn header_of(fetch: &Fetch) -> Option<RemoteHeader> {
    let header = fetch.header()?;
    Some(RemoteHeader {
        uid: fetch.uid?,
        flags: flag_bits(fetch.flags()),
        received: fetch
            .internal_date()
            .map_or(0, |date| date.timestamp_millis()),
        size: fetch.size.unwrap_or(0),
        header: header[..header.len().min(MAX_HEADER_BYTES)].to_vec(),
    })
}

impl Imap {
    /// Connects to the account's IMAP server and logs in.
    pub async fn connect(account: &MailAccount, trust: &Trust) -> Result<Imap, CoreError> {
        let server = &account.imap;
        let tcp = tls::connect_tcp(&server.host, server.port).await?;
        let client = match server.security {
            Security::Tls => {
                let stream = tls::upgrade(tcp, &server.host, trust).await?;
                let mut client = async_imap::Client::new(stream);
                greeting(&mut client).await?;
                client
            }
            Security::StartTls => {
                let mut plain = async_imap::Client::new(tcp);
                greeting(&mut plain).await?;
                // Without TLS nothing else is sent: no capability probe, no login (D-115).
                timed(plain.run_command_and_check_ok("STARTTLS", None))
                    .await
                    .map_err(|_| {
                        mail_error(
                            MailFailure::NoStartTls,
                            "the server does not offer an encrypted connection (STARTTLS)",
                        )
                    })?;
                // Anything the server sent after its answer is dropped with the plain stream.
                let stream = tls::upgrade(plain.into_inner(), &server.host, trust).await?;
                async_imap::Client::new(stream)
            }
        };
        let mut session = Self::login(client, account).await?;
        let capabilities = timed(session.capabilities()).await?;
        Ok(Imap {
            can_move: capabilities.has_str("MOVE"),
            uidplus: capabilities.has_str("UIDPLUS"),
            session,
            selected: None,
        })
    }

    async fn login(
        client: async_imap::Client<Stream>,
        account: &MailAccount,
    ) -> Result<async_imap::Session<Stream>, CoreError> {
        let refused = |error: async_imap::error::Error| match error {
            async_imap::error::Error::No(_) | async_imap::error::Error::Bad(_) => mail_error(
                MailFailure::Auth,
                "the server did not accept user name and password",
            ),
            other => imap_error(other),
        };
        let step = async {
            if account.password.is_ascii() && account.username.is_ascii() {
                client
                    .login(&account.username, &account.password)
                    .await
                    .map_err(|(error, _)| refused(error))
            } else {
                let mut response = Zeroizing::new(Vec::new());
                response.push(0);
                response.extend_from_slice(account.username.as_bytes());
                response.push(0);
                response.extend_from_slice(account.password.as_bytes());
                client
                    .authenticate("PLAIN", Plain { response })
                    .await
                    .map_err(|(error, _)| refused(error))
            }
        };
        match tokio::time::timeout(ANSWER_TIMEOUT, step).await {
            Ok(result) => result,
            Err(_) => Err(mail_error(
                MailFailure::Connect,
                "the server did not answer the login in time",
            )),
        }
    }

    /// Unasked news of the server are not used; dropping them keeps the queue empty.
    fn drain(&mut self) {
        while self.session.unsolicited_responses.try_recv().is_ok() {}
    }

    /// All folders, the special ones marked.
    pub async fn folders(&mut self) -> Result<Vec<RemoteFolder>, CoreError> {
        let names: Vec<_> = timed(async {
            self.session
                .list(Some(""), Some("*"))
                .await?
                .try_collect::<Vec<_>>()
                .await
        })
        .await?;
        let mut marked = HashSet::new();
        let mut folders = Vec::new();
        for name in names.iter().take(MAX_FOLDERS) {
            let raw = name.name().to_owned();
            let label = utf7::decode(&raw);
            let attributes = name.attributes();
            if attributes.iter().any(|attribute| {
                matches!(
                    attribute,
                    NameAttribute::Sent
                        | NameAttribute::Drafts
                        | NameAttribute::Trash
                        | NameAttribute::Junk
                        | NameAttribute::Archive
                )
            }) {
                marked.insert(raw.clone());
            }
            let selectable = !attributes.iter().any(|attribute| {
                matches!(attribute, NameAttribute::NoSelect)
                    || matches!(attribute, NameAttribute::Extension(text) if text.eq_ignore_ascii_case("\\NonExistent"))
            });
            folders.push(RemoteFolder {
                role: role_of(&raw, &label, attributes),
                name: raw,
                label,
                delimiter: name.delimiter().map(str::to_owned),
                selectable,
            });
        }
        unique_roles(&mut folders, &marked);
        self.drain();
        Ok(folders)
    }

    /// Selects `folder` (if it is not selected already) and tells its state.
    pub async fn select(&mut self, folder: &str) -> Result<Selected, CoreError> {
        let mailbox = timed(self.session.select(folder)).await?;
        self.selected = Some(folder.to_owned());
        self.drain();
        Ok(Selected {
            uid_validity: mailbox.uid_validity.unwrap_or(0),
            exists: mailbox.exists,
        })
    }

    async fn ensure_selected(&mut self, folder: &str) -> Result<(), CoreError> {
        if self.selected.as_deref() != Some(folder) {
            self.select(folder).await?;
        }
        Ok(())
    }

    /// The UIDs of all mails in the selected folder.
    pub async fn uids(&mut self, folder: &str) -> Result<HashSet<u32>, CoreError> {
        self.ensure_selected(folder).await?;
        let uids = timed(self.session.uid_search("ALL")).await?;
        self.drain();
        Ok(uids)
    }

    /// Heads (with flags, date of arrival and size) of the mails with these UIDs.
    pub async fn headers(
        &mut self,
        folder: &str,
        uids: &[u32],
    ) -> Result<Vec<RemoteHeader>, CoreError> {
        self.ensure_selected(folder).await?;
        let mut heads = Vec::new();
        for chunk in sorted(uids).chunks(UIDS_PER_COMMAND) {
            let set = sequence_set(chunk);
            let fetched: Vec<Fetch> = timed(async {
                self.session
                    .uid_fetch(
                        &set,
                        "(UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[HEADER])",
                    )
                    .await?
                    .try_collect()
                    .await
            })
            .await?;
            heads.extend(fetched.iter().filter_map(header_of));
        }
        self.drain();
        Ok(heads)
    }

    /// The flags of the mails with these UIDs.
    pub async fn flags(&mut self, folder: &str, uids: &[u32]) -> Result<Vec<(u32, u8)>, CoreError> {
        self.ensure_selected(folder).await?;
        let mut all = Vec::new();
        for chunk in sorted(uids).chunks(UIDS_PER_COMMAND * 5) {
            let set = sequence_set(chunk);
            let fetched: Vec<Fetch> = timed(async {
                self.session
                    .uid_fetch(&set, "(UID FLAGS)")
                    .await?
                    .try_collect()
                    .await
            })
            .await?;
            all.extend(
                fetched
                    .iter()
                    .filter_map(|fetch| Some((fetch.uid?, flag_bits(fetch.flags())))),
            );
        }
        self.drain();
        Ok(all)
    }

    /// The whole mail with this UID, unless it is larger than [`MAX_MESSAGE_BYTES`].
    pub async fn message(&mut self, folder: &str, uid: u32) -> Result<Vec<u8>, CoreError> {
        self.ensure_selected(folder).await?;
        let set = uid.to_string();
        let sizes: Vec<Fetch> = timed(async {
            self.session
                .uid_fetch(&set, "(UID RFC822.SIZE)")
                .await?
                .try_collect()
                .await
        })
        .await?;
        let size = sizes
            .iter()
            .find(|fetch| fetch.uid == Some(uid))
            .and_then(|fetch| fetch.size)
            .ok_or_else(|| mail_error(MailFailure::Gone, "the mail is no longer on the server"))?;
        if size > MAX_MESSAGE_BYTES {
            return Err(mail_error(
                MailFailure::TooLarge,
                &format!("the mail is too large ({size} bytes)"),
            ));
        }
        let fetched: Vec<Fetch> = timed(async {
            self.session
                .uid_fetch(&set, "(UID BODY.PEEK[])")
                .await?
                .try_collect()
                .await
        })
        .await?;
        self.drain();
        fetched
            .iter()
            .find(|fetch| fetch.uid == Some(uid))
            .and_then(Fetch::body)
            .map(|body| body[..body.len().min(MAX_MESSAGE_BYTES as usize)].to_vec())
            .ok_or_else(|| mail_error(MailFailure::Gone, "the mail is no longer on the server"))
    }

    /// Sets or removes a flag on these mails.
    pub async fn set_flag(
        &mut self,
        folder: &str,
        uids: &[u32],
        flag: u8,
        on: bool,
    ) -> Result<(), CoreError> {
        self.ensure_selected(folder).await?;
        let name = flag_name(flag)?;
        let sign = if on { '+' } else { '-' };
        for chunk in sorted(uids).chunks(UIDS_PER_COMMAND * 5) {
            let set = sequence_set(chunk);
            let query = format!("{sign}FLAGS.SILENT ({name})");
            timed(async {
                self.session
                    .uid_store(&set, &query)
                    .await?
                    .try_collect::<Vec<_>>()
                    .await
            })
            .await?;
        }
        self.drain();
        Ok(())
    }

    /// Moves these mails into `target`. Without MOVE they are copied and marked deleted; they
    /// are removed from the source only where the server can do that for exactly these mails
    /// (UIDPLUS) – a general EXPUNGE could take other mails marked deleted with it.
    pub async fn move_to(
        &mut self,
        folder: &str,
        uids: &[u32],
        target: &str,
    ) -> Result<(), CoreError> {
        self.ensure_selected(folder).await?;
        for chunk in sorted(uids).chunks(UIDS_PER_COMMAND * 5) {
            let set = sequence_set(chunk);
            if self.can_move {
                timed(self.session.uid_mv(&set, target)).await?;
                continue;
            }
            timed(self.session.uid_copy(&set, target)).await?;
            timed(async {
                self.session
                    .uid_store(&set, "+FLAGS.SILENT (\\Deleted)")
                    .await?
                    .try_collect::<Vec<_>>()
                    .await
            })
            .await?;
            if self.uidplus {
                timed(async {
                    self.session
                        .uid_expunge(&set)
                        .await?
                        .try_collect::<Vec<_>>()
                        .await
                })
                .await?;
            }
        }
        self.drain();
        Ok(())
    }

    /// Removes these mails for good (only ever from the trash; the interface asks before).
    pub async fn delete_forever(&mut self, folder: &str, uids: &[u32]) -> Result<(), CoreError> {
        self.ensure_selected(folder).await?;
        for chunk in sorted(uids).chunks(UIDS_PER_COMMAND * 5) {
            let set = sequence_set(chunk);
            timed(async {
                self.session
                    .uid_store(&set, "+FLAGS.SILENT (\\Deleted)")
                    .await?
                    .try_collect::<Vec<_>>()
                    .await
            })
            .await?;
            if self.uidplus {
                timed(async {
                    self.session
                        .uid_expunge(&set)
                        .await?
                        .try_collect::<Vec<_>>()
                        .await
                })
                .await?;
            }
        }
        self.drain();
        Ok(())
    }

    /// Stores a complete mail in `folder` (a sent mail in "Sent").
    pub async fn append(&mut self, folder: &str, seen: bool, mail: &[u8]) -> Result<(), CoreError> {
        let flags = seen.then_some("(\\Seen)");
        timed(self.session.append(folder, flags, None, mail)).await?;
        self.drain();
        Ok(())
    }

    /// Whether the connection still answers.
    pub async fn noop(&mut self) -> Result<(), CoreError> {
        timed(self.session.noop()).await?;
        self.drain();
        Ok(())
    }

    /// Says goodbye; errors do not matter any more at this point.
    pub async fn logout(mut self) {
        let _ = tokio::time::timeout(Duration::from_secs(5), self.session.logout()).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sequence_sets_are_compact() {
        assert_eq!(sequence_set(&sorted(&[5, 3, 4, 9, 4, 11, 10])), "3:5,9:11");
        assert_eq!(sequence_set(&sorted(&[7])), "7");
        assert_eq!(sequence_set(&sorted(&[0])), "");
    }

    #[test]
    fn special_folders_are_found_by_mark_or_usual_name() {
        assert_eq!(role_of("INBOX", "INBOX", &[]), Some(Role::Inbox));
        assert_eq!(
            role_of(
                "[Gmail]/Gesendet",
                "[Gmail]/Gesendet",
                &[NameAttribute::Sent]
            ),
            Some(Role::Sent)
        );
        assert_eq!(role_of("Entw&APw-rfe", "Entwürfe", &[]), Some(Role::Drafts));
        assert_eq!(
            role_of("INBOX.Trash", "INBOX.Trash", &[]),
            Some(Role::Trash)
        );
        assert_eq!(role_of("Projekte", "Projekte", &[]), None);
    }

    #[test]
    fn a_marked_folder_wins_over_a_folder_named_like_it() {
        let folder = |name: &str, role| RemoteFolder {
            name: name.into(),
            label: name.into(),
            delimiter: Some("/".into()),
            role: Some(role),
            selectable: true,
        };
        let mut folders = vec![folder("Sent", Role::Sent), folder("Gesendet", Role::Sent)];
        let marked = HashSet::from(["Gesendet".to_owned()]);
        unique_roles(&mut folders, &marked);
        assert_eq!(folders[0].role, None);
        assert_eq!(folders[1].role, Some(Role::Sent));
    }

    #[test]
    fn only_harmless_flags_can_be_set() {
        assert!(flag_name(flags::SEEN).is_ok());
        assert!(flag_name(flags::FLAGGED).is_ok());
        assert!(flag_name(flags::DELETED).is_err());
    }
}
