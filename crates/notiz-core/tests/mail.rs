//! Mail against small local IMAP and SMTP servers with a test certificate (docs/MAIL.md §5,
//! docs/TESTING.md): fetching, sending, moving, wrong password, missing STARTTLS, a foreign
//! certificate, a mail that is too large, and an encrypted store with nothing readable in it.
//! Nothing here leaves the computer: the servers listen on 127.0.0.1 and trust only their own
//! test root.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use notiz_core::CoreError;
use notiz_core::enigma::crypto::SecretKey;
use notiz_core::mail::MailFailure;
use notiz_core::mail::account::{MailAccount, Security, Server};
use notiz_core::mail::cache::MailCache;
use notiz_core::mail::compose::{self, Draft};
use notiz_core::mail::imap::{Imap, Role, flags};
use notiz_core::mail::tls::Trust;
use notiz_core::mail::{parse, smtp, sync};
use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::net::TcpListener;
use tokio_rustls::TlsAcceptor;

const USER: &str = "test@example.org";
const PASSWORD: &str = "richtiges-passwort";

// ---------------------------------------------------------------------------------------------
// Test certificates

struct Certs {
    root: CertificateDer<'static>,
    acceptor: TlsAcceptor,
}

fn certs() -> Certs {
    let ca_key = rcgen::KeyPair::generate().unwrap();
    let mut ca_params = rcgen::CertificateParams::new(Vec::<String>::new()).unwrap();
    ca_params.is_ca = rcgen::IsCa::Ca(rcgen::BasicConstraints::Unconstrained);
    ca_params
        .distinguished_name
        .push(rcgen::DnType::CommonName, "Test Root");
    let ca_cert = ca_params.self_signed(&ca_key).unwrap();
    let issuer = rcgen::Issuer::new(ca_params, ca_key);
    let leaf_key = rcgen::KeyPair::generate().unwrap();
    let leaf = rcgen::CertificateParams::new(vec!["localhost".to_owned()])
        .unwrap()
        .signed_by(&leaf_key, &issuer)
        .unwrap();
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let config = rustls::ServerConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_no_client_auth()
        .with_single_cert(
            vec![leaf.der().clone()],
            PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(leaf_key.serialize_der())),
        )
        .unwrap();
    Certs {
        root: ca_cert.der().clone(),
        acceptor: TlsAcceptor::from(Arc::new(config)),
    }
}

fn account(
    imap_port: u16,
    imap_security: Security,
    smtp_port: u16,
    smtp_security: Security,
) -> MailAccount {
    let mut account = MailAccount::default();
    account.id = "a1".into();
    account.name = "Test".into();
    account.display_name = "Test Person".into();
    account.address = USER.into();
    account.username = USER.into();
    account.password = PASSWORD.into();
    account.imap = Server {
        host: "localhost".into(),
        port: imap_port,
        security: imap_security,
    };
    account.smtp = Server {
        host: "localhost".into(),
        port: smtp_port,
        security: smtp_security,
    };
    account
}

fn failure(error: CoreError) -> MailFailure {
    match error {
        CoreError::Mail { failure, .. } => failure,
        other => panic!("not a mail error: {other}"),
    }
}

// ---------------------------------------------------------------------------------------------
// A small IMAP server: just what the app uses, answers as real servers write them.

#[derive(Clone)]
struct Stored {
    uid: u32,
    flags: Vec<String>,
    raw: Vec<u8>,
    /// A size to report instead of the real one (for "too large").
    claimed_size: Option<u32>,
}

#[derive(Default)]
struct Mailboxes {
    folders: BTreeMap<String, Vec<Stored>>,
    next_uid: BTreeMap<String, u32>,
    uid_validity: u32,
    logins: Vec<String>,
    /// The server hangs up when a folder is selected (a broken connection).
    hang_up_on_select: bool,
}

impl Mailboxes {
    fn add(&mut self, folder: &str, raw: &[u8], seen: bool) -> u32 {
        let uid = *self.next_uid.entry(folder.to_owned()).or_insert(1);
        self.next_uid.insert(folder.to_owned(), uid + 1);
        self.folders
            .entry(folder.to_owned())
            .or_default()
            .push(Stored {
                uid,
                flags: if seen { vec!["\\Seen".into()] } else { vec![] },
                raw: raw.to_vec(),
                claimed_size: None,
            });
        uid
    }
}

type Shared = Arc<Mutex<Mailboxes>>;

fn mailboxes() -> Shared {
    let mut boxes = Mailboxes {
        uid_validity: 7,
        ..Mailboxes::default()
    };
    for folder in ["INBOX", "Sent", "Trash", "Entw&APw-rfe"] {
        boxes.folders.insert(folder.into(), Vec::new());
    }
    boxes.add(
        "INBOX",
        &mail("Erste Mail", "anna@example.org", "Hallo!"),
        true,
    );
    boxes.add(
        "INBOX",
        &mail("Zweite Mail", "bert@example.org", "Wichtig."),
        false,
    );
    boxes.add(
        "INBOX",
        &mail("Dritte Mail", "carla@example.org", "Danke."),
        false,
    );
    Arc::new(Mutex::new(boxes))
}

fn mail(subject: &str, from: &str, text: &str) -> Vec<u8> {
    format!(
        "From: {from}\r\nTo: {USER}\r\nSubject: {subject}\r\nDate: Sat, 14 Nov 2026 10:00:00 +0100\r\n\
         Message-ID: <{}@example.org>\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n{text}\r\n",
        subject.replace(' ', "-")
    )
    .into_bytes()
}

/// UIDs in a sequence set like `1:3,7`.
fn uids_in(set: &str, all: &[u32]) -> Vec<u32> {
    let max = all.iter().copied().max().unwrap_or(0);
    let mut uids = Vec::new();
    for part in set.split(',') {
        let bound = |text: &str| {
            if text == "*" {
                max
            } else {
                text.parse().unwrap()
            }
        };
        let (low, high) = match part.split_once(':') {
            Some((a, b)) => (bound(a), bound(b)),
            None => (bound(part), bound(part)),
        };
        let (low, high) = (low.min(high), low.max(high));
        uids.extend(all.iter().copied().filter(|uid| (low..=high).contains(uid)));
    }
    uids
}

/// The arguments of a command line, quoted strings unquoted.
fn arguments(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut chars = line.chars().peekable();
    while let Some(&c) = chars.peek() {
        if c == ' ' {
            chars.next();
        } else if c == '"' {
            chars.next();
            let mut text = String::new();
            while let Some(c) = chars.next() {
                match c {
                    '\\' => text.extend(chars.next()),
                    '"' => break,
                    c => text.push(c),
                }
            }
            out.push(text);
        } else if c == '(' {
            let mut text = String::new();
            for c in chars.by_ref() {
                text.push(c);
                if c == ')' {
                    break;
                }
            }
            out.push(text);
        } else {
            let mut text = String::new();
            while let Some(&c) = chars.peek() {
                if c == ' ' {
                    break;
                }
                text.push(c);
                chars.next();
            }
            out.push(text);
        }
    }
    out
}

async fn write<S: AsyncWrite + Unpin>(stream: &mut S, text: &str) {
    stream.write_all(text.as_bytes()).await.unwrap();
    stream.flush().await.unwrap();
}

/// Serves one IMAP connection that is TLS already (or plain, for the phase before STARTTLS
/// in a server that does not offer it).
async fn imap_session<S: AsyncRead + AsyncWrite + Unpin>(stream: S, boxes: Shared, greet: bool) {
    let mut stream = BufReader::new(stream);
    if greet {
        write(
            &mut stream,
            "* OK [CAPABILITY IMAP4rev1 MOVE UIDPLUS AUTH=PLAIN] Testserver\r\n",
        )
        .await;
    }
    let mut selected: Option<String> = None;
    loop {
        let mut line = String::new();
        if stream.read_line(&mut line).await.unwrap_or(0) == 0 {
            return;
        }
        let line = line.trim_end().to_owned();
        let (tag, rest) = line.split_once(' ').unwrap_or((&line, ""));
        let (command, rest) = rest.split_once(' ').unwrap_or((rest, ""));
        let command = command.to_ascii_uppercase();
        let reply = |text: &str| format!("{tag} {text}\r\n");
        match command.as_str() {
            "CAPABILITY" => {
                write(
                    &mut stream,
                    "* CAPABILITY IMAP4rev1 MOVE UIDPLUS AUTH=PLAIN\r\n",
                )
                .await;
                write(&mut stream, &reply("OK done")).await;
            }
            "LOGIN" => {
                let args = arguments(rest);
                boxes.lock().unwrap().logins.push(args[0].clone());
                if args[0] == USER && args[1] == PASSWORD {
                    write(&mut stream, &reply("OK logged in")).await;
                } else {
                    write(
                        &mut stream,
                        &reply("NO [AUTHENTICATIONFAILED] invalid credentials"),
                    )
                    .await;
                }
            }
            "STARTTLS" => {
                write(&mut stream, &reply("BAD STARTTLS not supported")).await;
            }
            "LIST" => {
                for line in [
                    "* LIST (\\HasNoChildren) \"/\" INBOX",
                    "* LIST (\\HasNoChildren \\Sent) \"/\" Sent",
                    "* LIST (\\HasNoChildren \\Trash) \"/\" Trash",
                    "* LIST (\\HasNoChildren \\Drafts) \"/\" \"Entw&APw-rfe\"",
                ] {
                    write(&mut stream, &format!("{line}\r\n")).await;
                }
                write(&mut stream, &reply("OK LIST done")).await;
            }
            "SELECT" | "EXAMINE" => {
                if boxes.lock().unwrap().hang_up_on_select {
                    return;
                }
                let folder = arguments(rest)[0].clone();
                let (exists, validity, next) = {
                    let boxes = boxes.lock().unwrap();
                    let exists = boxes.folders.get(&folder).map(Vec::len);
                    (
                        exists,
                        boxes.uid_validity,
                        boxes.next_uid.get(&folder).copied().unwrap_or(1),
                    )
                };
                let Some(exists) = exists else {
                    write(&mut stream, &reply("NO no such folder")).await;
                    continue;
                };
                selected = Some(folder);
                write(
                    &mut stream,
                    &format!(
                        "* {exists} EXISTS\r\n* 0 RECENT\r\n* OK [UIDVALIDITY {validity}] ok\r\n\
                         * OK [UIDNEXT {next}] ok\r\n* FLAGS (\\Seen \\Answered \\Flagged \\Deleted \\Draft)\r\n"
                    ),
                )
                .await;
                write(&mut stream, &reply("OK [READ-WRITE] SELECT done")).await;
            }
            "UID" => {
                let (sub, args) = rest.split_once(' ').unwrap_or((rest, ""));
                let folder = selected.clone().unwrap_or_default();
                uid_command(
                    &mut stream,
                    &boxes,
                    &folder,
                    &sub.to_ascii_uppercase(),
                    args,
                )
                .await;
                write(&mut stream, &reply("OK UID done")).await;
            }
            "APPEND" => {
                let args = arguments(rest);
                let folder = args[0].clone();
                let size: usize = line
                    .rsplit_once('{')
                    .and_then(|(_, size)| size.trim_end_matches('}').parse().ok())
                    .unwrap();
                write(&mut stream, "+ go ahead\r\n").await;
                let mut raw = vec![0u8; size];
                stream.read_exact(&mut raw).await.unwrap();
                let mut end = String::new();
                stream.read_line(&mut end).await.unwrap();
                let seen = args.iter().any(|arg| arg.contains("\\Seen"));
                let uid = boxes.lock().unwrap().add(&folder, &raw, seen);
                write(
                    &mut stream,
                    &reply(&format!("OK [APPENDUID 7 {uid}] APPEND done")),
                )
                .await;
            }
            "NOOP" => write(&mut stream, &reply("OK NOOP done")).await,
            "LOGOUT" => {
                write(&mut stream, "* BYE bye\r\n").await;
                write(&mut stream, &reply("OK LOGOUT done")).await;
                return;
            }
            _ => write(&mut stream, &reply("BAD unknown command")).await,
        }
    }
}

async fn uid_command<S: AsyncWrite + Unpin>(
    stream: &mut S,
    boxes: &Shared,
    folder: &str,
    sub: &str,
    args: &str,
) {
    let snapshot: Vec<Stored> = boxes
        .lock()
        .unwrap()
        .folders
        .get(folder)
        .cloned()
        .unwrap_or_default();
    let all: Vec<u32> = snapshot.iter().map(|stored| stored.uid).collect();
    let seq = |uid: u32| all.iter().position(|&known| known == uid).unwrap() + 1;
    match sub {
        "SEARCH" => {
            let list: Vec<String> = all.iter().map(ToString::to_string).collect();
            write(stream, &format!("* SEARCH {}\r\n", list.join(" "))).await;
        }
        "FETCH" => {
            let (set, items) = args.split_once(' ').unwrap();
            for uid in uids_in(set, &all) {
                let stored = snapshot.iter().find(|stored| stored.uid == uid).unwrap();
                let mut head = format!("* {} FETCH (UID {uid}", seq(uid));
                let mut literal: Option<(&str, Vec<u8>)> = None;
                if items.contains("FLAGS") {
                    head.push_str(&format!(" FLAGS ({})", stored.flags.join(" ")));
                }
                if items.contains("INTERNALDATE") {
                    head.push_str(" INTERNALDATE \"14-Nov-2026 10:00:00 +0100\"");
                }
                if items.contains("RFC822.SIZE") {
                    let size = stored.claimed_size.unwrap_or(stored.raw.len() as u32);
                    head.push_str(&format!(" RFC822.SIZE {size}"));
                }
                if items.contains("BODY.PEEK[HEADER]") {
                    let end = stored
                        .raw
                        .windows(4)
                        .position(|w| w == b"\r\n\r\n")
                        .map_or(stored.raw.len(), |at| at + 4);
                    literal = Some(("BODY[HEADER]", stored.raw[..end].to_vec()));
                } else if items.contains("BODY.PEEK[]") {
                    literal = Some(("BODY[]", stored.raw.clone()));
                }
                match literal {
                    Some((name, bytes)) => {
                        write(stream, &format!("{head} {name} {{{}}}\r\n", bytes.len())).await;
                        stream.write_all(&bytes).await.unwrap();
                        write(stream, ")\r\n").await;
                    }
                    None => write(stream, &format!("{head})\r\n")).await,
                }
            }
        }
        "STORE" => {
            let mut parts = args.splitn(3, ' ');
            let (set, mode, list) = (
                parts.next().unwrap(),
                parts.next().unwrap(),
                parts.next().unwrap(),
            );
            let names: Vec<String> = list
                .trim_matches(['(', ')'])
                .split(' ')
                .map(str::to_owned)
                .collect();
            let uids = uids_in(set, &all);
            let mut boxes = boxes.lock().unwrap();
            for stored in boxes.folders.get_mut(folder).unwrap() {
                if uids.contains(&stored.uid) {
                    if mode.starts_with('+') {
                        for name in &names {
                            if !stored.flags.contains(name) {
                                stored.flags.push(name.clone());
                            }
                        }
                    } else {
                        stored.flags.retain(|flag| !names.contains(flag));
                    }
                }
            }
        }
        "MOVE" => {
            let (set, target) = args.split_once(' ').unwrap();
            let target = arguments(target)[0].clone();
            let uids = uids_in(set, &all);
            {
                let mut boxes = boxes.lock().unwrap();
                let moving: Vec<Stored> = boxes.folders[folder]
                    .iter()
                    .filter(|s| uids.contains(&s.uid))
                    .cloned()
                    .collect();
                boxes
                    .folders
                    .get_mut(folder)
                    .unwrap()
                    .retain(|s| !uids.contains(&s.uid));
                for stored in moving {
                    boxes.add(
                        &target,
                        &stored.raw,
                        stored.flags.contains(&"\\Seen".to_owned()),
                    );
                }
            }
            for uid in uids.iter().rev() {
                write(stream, &format!("* {} EXPUNGE\r\n", seq(*uid))).await;
            }
        }
        "EXPUNGE" => {
            let uids = uids_in(args, &all);
            let mut boxes = boxes.lock().unwrap();
            boxes
                .folders
                .get_mut(folder)
                .unwrap()
                .retain(|s| !(uids.contains(&s.uid) && s.flags.contains(&"\\Deleted".to_owned())));
        }
        _ => {}
    }
}

/// An IMAP server with TLS from the first byte; returns its port.
async fn imap_server(certs: &Certs, boxes: Shared) -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let acceptor = certs.acceptor.clone();
    tokio::spawn(async move {
        while let Ok((tcp, _)) = listener.accept().await {
            let acceptor = acceptor.clone();
            let boxes = boxes.clone();
            tokio::spawn(async move {
                if let Ok(tls) = acceptor.accept(tcp).await {
                    imap_session(tls, boxes, true).await;
                }
            });
        }
    });
    port
}

/// A server that greets in plain text and does not offer STARTTLS.
async fn plain_imap_server(boxes: Shared) -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        while let Ok((tcp, _)) = listener.accept().await {
            tokio::spawn(imap_session(tcp, boxes.clone(), true));
        }
    });
    port
}

// ---------------------------------------------------------------------------------------------
// A small SMTP server

#[derive(Default, Debug, Clone)]
struct Received {
    hello: Vec<String>,
    tls_before_auth: bool,
    from: String,
    to: Vec<String>,
    data: String,
}

/// Any connection, plain or TLS, so STARTTLS can swap one for the other.
trait Io: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Io for T {}

async fn smtp_session(
    stream: Box<dyn Io>,
    received: Arc<Mutex<Received>>,
    starttls: Option<TlsAcceptor>,
    in_tls: bool,
) {
    let mut stream = BufReader::new(stream);
    if !in_tls || starttls.is_none() {
        write(&mut stream, "220 test.example ESMTP\r\n").await;
    }
    loop {
        let mut line = String::new();
        if stream.read_line(&mut line).await.unwrap_or(0) == 0 {
            return;
        }
        let line = line.trim_end().to_owned();
        let upper = line.to_ascii_uppercase();
        if upper.starts_with("EHLO") {
            received.lock().unwrap().hello.push(line[5..].to_owned());
            if starttls.is_some() && !in_tls {
                write(
                    &mut stream,
                    "250-test.example\r\n250-STARTTLS\r\n250 8BITMIME\r\n",
                )
                .await;
            } else {
                write(
                    &mut stream,
                    "250-test.example\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n",
                )
                .await;
            }
        } else if upper == "STARTTLS" {
            write(&mut stream, "220 go ahead\r\n").await;
            let acceptor = starttls.clone().unwrap();
            let tls = acceptor.accept(stream.into_inner()).await.unwrap();
            return Box::pin(smtp_session(Box::new(tls), received, starttls, true)).await;
        } else if upper.starts_with("AUTH PLAIN") {
            use base64::Engine;
            let decoded = base64::engine::general_purpose::STANDARD
                .decode(line[11..].trim())
                .unwrap_or_default();
            let expected = format!("\0{USER}\0{PASSWORD}");
            received.lock().unwrap().tls_before_auth = in_tls;
            if decoded == expected.as_bytes() {
                write(&mut stream, "235 2.7.0 accepted\r\n").await;
            } else {
                write(&mut stream, "535 5.7.8 authentication failed\r\n").await;
            }
        } else if upper.starts_with("MAIL FROM:") {
            received.lock().unwrap().from = line[10..].to_owned();
            write(&mut stream, "250 ok\r\n").await;
        } else if upper.starts_with("RCPT TO:") {
            received.lock().unwrap().to.push(line[8..].to_owned());
            write(&mut stream, "250 ok\r\n").await;
        } else if upper == "DATA" {
            write(&mut stream, "354 go ahead\r\n").await;
            let mut data = String::new();
            loop {
                let mut part = String::new();
                stream.read_line(&mut part).await.unwrap();
                if part == ".\r\n" {
                    break;
                }
                data.push_str(&part);
            }
            received.lock().unwrap().data = data;
            write(&mut stream, "250 queued\r\n").await;
        } else if upper == "QUIT" {
            write(&mut stream, "221 bye\r\n").await;
            return;
        } else {
            write(&mut stream, "250 ok\r\n").await;
        }
    }
}

/// An SMTP server: TLS from the start, or STARTTLS (`starttls`).
async fn smtp_server(certs: &Certs, starttls: bool) -> (u16, Arc<Mutex<Received>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let received = Arc::new(Mutex::new(Received::default()));
    let acceptor = certs.acceptor.clone();
    let shared = received.clone();
    tokio::spawn(async move {
        while let Ok((tcp, _)) = listener.accept().await {
            let acceptor = acceptor.clone();
            let received = shared.clone();
            tokio::spawn(async move {
                if starttls {
                    smtp_session(Box::new(tcp), received, Some(acceptor), false).await;
                } else if let Ok(tls) = acceptor.accept(tcp).await {
                    smtp_session(Box::new(tls), received, None, true).await;
                }
            });
        }
    });
    (port, received)
}

// ---------------------------------------------------------------------------------------------
// Tests

#[tokio::test(flavor = "multi_thread")]
async fn folders_and_mails_are_fetched_into_the_encrypted_store() {
    let certs = certs();
    let boxes = mailboxes();
    let port = imap_server(&certs, boxes.clone()).await;
    let trust = Trust::Roots(vec![certs.root.clone()]);
    let account = account(port, Security::Tls, 1, Security::Tls);

    let mut imap = Imap::connect(&account, &trust).await.unwrap();
    let remote = imap.folders().await.unwrap();
    let names: Vec<&str> = remote.iter().map(|folder| folder.label.as_str()).collect();
    assert_eq!(names, ["INBOX", "Sent", "Trash", "Entwürfe"]);
    assert_eq!(remote[0].role, Some(Role::Inbox));
    assert_eq!(remote[1].role, Some(Role::Sent));
    assert_eq!(remote[3].role, Some(Role::Drafts));

    let dir = tempfile::tempdir().unwrap();
    let key = SecretKey::from_slice(&[3u8; 32]).unwrap();
    let (mut cache, _) = MailCache::open(dir.path(), key, 1).unwrap();
    let folders = cache.set_folders("a1", &remote).unwrap();
    let inbox = folders[0].id;

    let state = cache.folder_state(inbox).unwrap();
    let update = sync::fetch(&mut imap, "INBOX", &state).await.unwrap();
    assert_eq!(update.new.len(), 3);
    assert_eq!(update.uid_validity, 7);
    cache.apply(inbox, &update).unwrap();
    let list = cache.list(inbox, 0, 50).unwrap();
    assert_eq!(list.len(), 3);
    assert_eq!(list[0].summary.subject, "Dritte Mail");
    assert_eq!(cache.folders("a1").unwrap()[0].unread, 2);

    // A second sync fetches nothing new; a flag changed on the server arrives.
    {
        let mut boxes = boxes.lock().unwrap();
        boxes.folders.get_mut("INBOX").unwrap()[1]
            .flags
            .push("\\Seen".into());
    }
    let state = cache.folder_state(inbox).unwrap();
    let update = sync::fetch(&mut imap, "INBOX", &state).await.unwrap();
    assert!(update.new.is_empty());
    assert_eq!(update.flags, vec![(2, flags::SEEN)]);
    cache.apply(inbox, &update).unwrap();

    // Opening a mail fetches it once and keeps it encrypted.
    let raw = imap.message("INBOX", 2).await.unwrap();
    cache.store_body(inbox, 2, &raw).unwrap();
    let view = parse::view(&cache.body(inbox, 2).unwrap().unwrap()).unwrap();
    assert_eq!(view.text.trim(), "Wichtig.");
    imap.logout().await;
    drop(cache);

    let mut bytes = std::fs::read(dir.path().join("mail.sqlite")).unwrap();
    if let Ok(wal) = std::fs::read(dir.path().join("mail.sqlite-wal")) {
        bytes.extend(wal);
    }
    let text = String::from_utf8_lossy(&bytes);
    for secret in ["Erste Mail", "Wichtig", "anna@example.org", "Entw", "Sent"] {
        assert!(!text.contains(secret), "{secret} is readable in the store");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn flags_moving_and_deleting_reach_the_server() {
    let certs = certs();
    let boxes = mailboxes();
    let port = imap_server(&certs, boxes.clone()).await;
    let trust = Trust::Roots(vec![certs.root.clone()]);
    let mut imap = Imap::connect(&account(port, Security::Tls, 1, Security::Tls), &trust)
        .await
        .unwrap();

    imap.set_flag("INBOX", &[3], flags::SEEN, true)
        .await
        .unwrap();
    imap.set_flag("INBOX", &[3], flags::FLAGGED, true)
        .await
        .unwrap();
    imap.set_flag("INBOX", &[1], flags::SEEN, false)
        .await
        .unwrap();
    assert!(
        imap.set_flag("INBOX", &[1], flags::DELETED, true)
            .await
            .is_err()
    );
    {
        let boxes = boxes.lock().unwrap();
        let inbox = &boxes.folders["INBOX"];
        assert_eq!(inbox[2].flags, ["\\Seen", "\\Flagged"]);
        assert!(inbox[0].flags.is_empty());
    }

    imap.move_to("INBOX", &[2], "Trash").await.unwrap();
    {
        let boxes = boxes.lock().unwrap();
        assert_eq!(boxes.folders["INBOX"].len(), 2);
        assert_eq!(boxes.folders["Trash"].len(), 1);
    }
    imap.delete_forever("Trash", &[1]).await.unwrap();
    assert!(boxes.lock().unwrap().folders["Trash"].is_empty());
    imap.logout().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_wrong_password_is_reported_as_such() {
    let certs = certs();
    let boxes = mailboxes();
    let port = imap_server(&certs, boxes.clone()).await;
    let trust = Trust::Roots(vec![certs.root.clone()]);
    let mut wrong = account(port, Security::Tls, 1, Security::Tls);
    wrong.password = "falsch".into();
    let error = Imap::connect(&wrong, &trust).await.err().unwrap();
    assert_eq!(failure(error), MailFailure::Auth);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_server_without_starttls_gets_no_password() {
    let boxes = mailboxes();
    let port = plain_imap_server(boxes.clone()).await;
    let trust = Trust::Roots(vec![certs().root]);
    let error = Imap::connect(&account(port, Security::StartTls, 1, Security::Tls), &trust)
        .await
        .err()
        .unwrap();
    assert_eq!(failure(error), MailFailure::NoStartTls);
    assert!(
        boxes.lock().unwrap().logins.is_empty(),
        "nothing about the account may go over a plain connection"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_certificate_the_computer_does_not_trust_is_refused() {
    let certs = certs();
    let boxes = mailboxes();
    let port = imap_server(&certs, boxes.clone()).await;
    let foreign = Trust::Roots(vec![self::certs().root]);
    let error = Imap::connect(&account(port, Security::Tls, 1, Security::Tls), &foreign)
        .await
        .err()
        .unwrap();
    assert_eq!(failure(error), MailFailure::Tls);
    assert!(boxes.lock().unwrap().logins.is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_broken_connection_changes_nothing_in_the_store() {
    let certs = certs();
    let boxes = mailboxes();
    let port = imap_server(&certs, boxes.clone()).await;
    let trust = Trust::Roots(vec![certs.root.clone()]);
    let mut imap = Imap::connect(&account(port, Security::Tls, 1, Security::Tls), &trust)
        .await
        .unwrap();
    let remote = imap.folders().await.unwrap();
    let dir = tempfile::tempdir().unwrap();
    let key = SecretKey::from_slice(&[4u8; 32]).unwrap();
    let (mut cache, _) = MailCache::open(dir.path(), key, 1).unwrap();
    let inbox = cache.set_folders("a1", &remote).unwrap()[0].id;
    let update = sync::fetch(&mut imap, "INBOX", &cache.folder_state(inbox).unwrap())
        .await
        .unwrap();
    cache.apply(inbox, &update).unwrap();

    boxes.lock().unwrap().hang_up_on_select = true;
    let error = sync::fetch(&mut imap, "INBOX", &cache.folder_state(inbox).unwrap())
        .await
        .err()
        .unwrap();
    assert_eq!(failure(error), MailFailure::Connect);
    assert_eq!(cache.list(inbox, 0, 50).unwrap().len(), 3);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_mail_that_is_too_large_is_not_fetched() {
    let certs = certs();
    let boxes = mailboxes();
    boxes.lock().unwrap().folders.get_mut("INBOX").unwrap()[0].claimed_size =
        Some(60 * 1024 * 1024);
    let port = imap_server(&certs, boxes).await;
    let trust = Trust::Roots(vec![certs.root.clone()]);
    let mut imap = Imap::connect(&account(port, Security::Tls, 1, Security::Tls), &trust)
        .await
        .unwrap();
    let error = imap.message("INBOX", 1).await.err().unwrap();
    assert_eq!(failure(error), MailFailure::TooLarge);
}

#[tokio::test(flavor = "multi_thread")]
async fn sending_goes_over_tls_and_keeps_bcc_hidden() {
    for starttls in [false, true] {
        let certs = certs();
        let (port, received) = smtp_server(&certs, starttls).await;
        let trust = Trust::Roots(vec![certs.root.clone()]);
        let security = if starttls {
            Security::StartTls
        } else {
            Security::Tls
        };
        let account = account(1, Security::Tls, port, security);
        smtp::check(&account, &trust).await.unwrap();

        let draft = Draft {
            to: vec!["Anna <anna@example.org>".into()],
            bcc: vec!["versteckt@example.org".into()],
            subject: "Termin".into(),
            text: "Bis morgen.\n.\nPunkt allein in einer Zeile.".into(),
            ..Draft::default()
        };
        let built = compose::build(&account, &draft, &[], 1_794_646_800_000).unwrap();
        smtp::send(&account, &trust, &built.envelope, &built.wire)
            .await
            .unwrap();

        let received = received.lock().unwrap().clone();
        assert!(received.tls_before_auth, "the password only goes over TLS");
        assert!(
            received.hello.iter().all(|name| name == "[127.0.0.1]"),
            "{:?}",
            received.hello
        );
        assert_eq!(received.from, format!("<{USER}>"));
        assert_eq!(
            received.to,
            ["<anna@example.org>", "<versteckt@example.org>"]
        );
        assert!(received.data.contains("Subject: Termin"));
        assert!(!received.data.contains("versteckt@example.org"));
        assert!(received.data.contains("Punkt allein"));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_refused_smtp_login_is_reported_as_such() {
    let certs = certs();
    let (port, _) = smtp_server(&certs, false).await;
    let trust = Trust::Roots(vec![certs.root.clone()]);
    let mut account = account(1, Security::Tls, port, Security::Tls);
    account.password = "falsch".into();
    let error = smtp::check(&account, &trust).await.err().unwrap();
    assert_eq!(failure(error), MailFailure::Auth);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_sent_mail_is_kept_in_the_sent_folder() {
    let certs = certs();
    let boxes = mailboxes();
    let port = imap_server(&certs, boxes.clone()).await;
    let trust = Trust::Roots(vec![certs.root.clone()]);
    let account = account(port, Security::Tls, 1, Security::Tls);
    let draft = Draft {
        to: vec!["anna@example.org".into()],
        bcc: vec!["versteckt@example.org".into()],
        subject: "Kopie".into(),
        text: "Text".into(),
        ..Draft::default()
    };
    let built = compose::build(&account, &draft, &[], 0).unwrap();
    let mut imap = Imap::connect(&account, &trust).await.unwrap();
    imap.append("Sent", true, &built.copy).await.unwrap();
    let boxes = boxes.lock().unwrap();
    let sent = &boxes.folders["Sent"][0];
    assert_eq!(sent.flags, ["\\Seen"]);
    assert!(String::from_utf8_lossy(&sent.raw).contains("versteckt@example.org"));
}
