# Mail (M26)

M26-1 to M26-5, decisions D-115 and D-116. Goal: an area for mail like a desktop mail client – add own accounts,
receive and send mail, with a strong focus on security.

## 1. What the area does

- **Accounts** with address, display name, user name and password (with many providers an *app password*). Servers and
  ports of well-known providers are built in (Gmail, iCloud, GMX, WEB.DE, T-Online, Posteo, mailbox.org, IONOS, Yahoo;
  recognised by the address); otherwise the app suggests `imap.<domain>` and `smtp.<domain>` with TLS, and the servers
  can be entered by hand. Before saving, the app checks the login on both servers. Outlook.com and Hotmail are
  recognised but blocked with a notice (§6).
- **Receiving** over IMAP: the server's folders (inbox, sent, drafts, trash, spam, archive – recognised by the server's
  special-use flags), newest mail first in each folder. Fetching when the area opens, every 5 minutes while it is
  unlocked, and on request.
- **Reading:** sender with the real address, recipients, date, subject, text; HTML mail cleaned (§3). Attachments with
  name, type and size – saved through the file dialog.
- **Organising:** read/unread, flag, move to another folder, **delete = move to the server's trash**; only the trash
  itself deletes permanently, after a confirmation.
- **Writing:** new mail, reply, reply all, forward; To, Cc, Bcc, subject, text, attachments. Sending goes over SMTP; the
  mail is then stored in the “Sent” folder unless the server does so itself. Drafts stay stored locally until they are
  sent or discarded; while writing, the app saves every 20 seconds and when the window closes (list “Not sent”). Enter
  alone never sends, only the button or Cmd/Ctrl+Enter; without a subject the app asks once.
- **Searching** in sender, recipients and subject of the mail stored locally.

Deliberately **not** in the first version: sign-in through OAuth (§6), answering calendar invitations, rules and
filters, S/MIME and PGP, read receipts, loading external images, HTML formatting while writing.

## 2. Threat model

| Attacker or danger | Goal | Protection |
|---|---|---|
| Someone on the network (open Wi-Fi, a manipulated router) | Read or change passwords and mail | Only TLS 1.2/1.3 with certificate verification against the system's trust store; no plain-text connection, no exception for invalid certificates. STARTTLS is mandatory: if the server does not offer it, the app aborts (no downgrade). Login only after a successful TLS handshake. |
| Whoever gets hold of the laptop, folder, backup or cloud copy | Read credentials and mail | Credentials live in the password manager's vault (ENIGMA, Argon2id and XChaCha20-Poly1305). Locally stored mail and drafts are encrypted with a mail key of their own that exists only in the vault (§4). Without the master password nothing is readable – not even subject lines. |
| A malicious mail | Run code, track the reader, steal data, deceive | HTML is cleaned in the Rust core with an allow list (no scripts, forms, frames, event attributes, no CSS with addresses, no external images). It is shown in an isolated `iframe` (`sandbox` without scripts and without access to the app) with its own CSP `default-src 'none'`. Tracking pixels do not load. Links open only after a confirmation showing the real target, in the system browser (D-42). |
| Deception (phishing) | Lure into a click or a reply | The real sender address always stands beside the name; if the name contains a different address, a notice appears. A differing reply-to address is shown. |
| Dangerous attachments | Start a program | Attachments never open by themselves. Executable files (for example `.exe`, `.app`, `.sh`, `.bat`, `.ps1`, `.js`, `.jar`, `.scr`, `.msi`, `.dmg`, `.pkg`) can only be saved, not opened; everything else opens like page attachments through a read-only copy (D-65). |
| A faulty or malicious server | Crash the app, fill the memory | Time limits (connect 20 s, responses 60 s), size limits (one mail at most 50 MB, attachments to send 25 MB in total, at most 2,000 mails per fetch and folder), parsers without `unsafe` in the Rust core, no crash on nonsense – only an error message. |
| The app's own UI (for example through a webview vulnerability) | Steal passwords | Passwords travel from the UI to the core only once, during setup, and never back; the core keeps them in types that overwrite themselves when released (`zeroize`) and log nothing. |

More: when sending, the app introduces itself as `[127.0.0.1]` instead of the computer's name, and the Message-ID
carries the domain of the sender address – the computer name never ends up in a mail. Mail can only be used while the
vault is unlocked; its lock after inactivity applies here too (automatic fetching does not count as use and does not
keep the vault open).

Limits: whoever operates the unlocked computer can read and send mail. Content on the server is protected by the
provider. A mail is only as safe on its way between mail servers as those servers transmit it.

## 3. Displaying mail

- Plain-text mail is shown as text, addresses in it as links (with a confirmation).
- HTML mail: cleaned with `ammonia` (allow list: paragraphs, headings, lists, tables, emphasis, links, quotes,
  `pre`/`code`, images **only** from the mail itself as `data:` addresses; attributes for alignment and simple styles).
  `style` attributes stay only without `url(` and `@import`. Links get `rel="noopener noreferrer"`.
- External images are removed; a notice names their number (“3 external images not loaded”). They cannot be loaded on
  purpose, because the app opens no connections that do not serve fetching ([DEVELOPMENT.md](DEVELOPMENT.md)).
- `<style>` blocks are dropped entirely (CSS cannot be cleaned reliably); mail looks plainer as a result.
- Images embedded in the mail itself (`cid:`) become `data:` addresses (at most 2 MB per image, 10 MB in total).
- The cleaned mail sits in an `iframe srcdoc` with `sandbox="allow-same-origin"` – **without** `allow-scripts`, so no
  script ever runs inside – and its own CSP (`default-src 'none'; img-src data:; style-src 'unsafe-inline'`). The app
  reads the frame only to adjust its height and to take the links out.
- **Links** have no effect inside the frame: WebKit (the app's engine on macOS) runs no event handlers at all in a frame
  without scripts, not even the app's – a click could not be intercepted and would load the page inside the frame. So
  after loading, the app removes every `href` and lists the links below the mail: text and real address (names with
  non-Latin characters in their `xn--` form), and where shown and real address differ, the notice “text shows a
  different address”. Opening happens only after a confirmation (D-42); `mailto:` opens a new mail (D-116).
- Warnings stand above the content when the sender's name looks like another address or replies go to another
  address.
- **Attachments:** opening writes a read-only copy into the folder for opened files (as for page attachments, cleaned up
  after 7 days) and hands it to the system; programs and scripts are refused before writing and can only be saved.

## 4. Storage

- **Account data and passwords** in the password manager's vault, as a part of their own beside the entries
  (`mailAccounts`), plus a random 256-bit **mail key** (`mailKey`). Vault content version 2: older app versions refuse
  the vault instead of losing the mail parts when writing.
- **Mail, folder state and drafts** in `mail/mail.sqlite` in the workspace folder. Per mail only the technical data the
  synchronisation with the server needs is stored in plain text (account ID, folder ID, UID, UIDVALIDITY, flags such as
  read, a date for sorting, size); headers and content are encrypted per mail with XChaCha20-Poly1305 under the mail
  key (a random nonce per entry; the kind of entry, folder ID and UID serve as additional data, for folder names and
  drafts the account ID and the entry's own ID – so entries cannot be swapped). Folder names likewise.
- Encryption and decryption happen only in the `enigma` module ([DEVELOPMENT.md](DEVELOPMENT.md)), which offers a small
  interface “seal/open with the mail key” for this.
- The database is a cache: if it is lost, the app fetches the mail again from the server. Only drafts exist there
  alone; they are written with `synchronous=FULL`. If the mail key does not fit (for example a different vault), the
  file is set aside (`mail-<time>.unreadable.sqlite`), never deleted. Workspace search, versions and exports never see
  mail.
- Per folder the app keeps the newest 500 mails (more with “Load older”); content is fetched when first opened and then
  kept encrypted.
- Mail in memory: the UI receives one page of the list (sender, subject, date, flags) and, on request, a single mail.

## 5. Code

- `crates/notiz-core/src/mail/` (without Tauri): `account` (accounts, known providers, checks), `tls` (rustls with the
  system's trust store; an own root in tests), `imap` (async-imap), `smtp` (lettre), `parse` (mail-parser), `sanitize`
  (ammonia), `compose` (lettre), `utf7` (folder names), `cache` (SQLite with sealed entries, a connection of its own
  behind a lock instead of the workspace's writer thread, D-115), `sync` (synchronising a folder). Network parts are
  `async` and run on the app's tokio runtime; database work runs separately.
- `src-tauri/src/commands/mail.rs`: thin commands, open IMAP connections per account (closed when the vault locks);
  `src/core/ipc/mail.ts`: the UI's calls.
- `src/features/mail/`: the view `view:mail` with three columns (folders, list, reading pane; two or one when narrow), a
  window for writing, accounts in the menu beside the account name. `mailModel.ts` holds the pure functions (replies,
  addresses, warnings), `presets.ts` the known providers, `useMail.ts` the state. The area is visible only while
  unlocked; locking discards all mail shown. Unlike the password manager, mail does not lock when the area is left, only
  after inactivity (D-116).
- Libraries (all MIT and/or Apache-2.0, ring also ISC; D-15): `async-imap`, `lettre` (SMTP and message building only,
  TLS through rustls with ring), `rustls`, `tokio-rustls`, `rustls-platform-verifier`, `mail-parser`, `ammonia`, `tokio`;
  for tests `rcgen` (test certificates).
- Tests: a small IMAP and SMTP test server in the integration tests (local, with a test certificate) – fetching, sending,
  moving, wrong password, a server without STARTTLS, a wrong certificate, a dropped connection, an oversized mail;
  cleaning with malicious HTML samples; nothing readable in `mail.sqlite`.

## 6. Providers with OAuth

Microsoft (Outlook.com, Hotmail, Microsoft 365) allows IMAP and SMTP only with OAuth 2.0; Google offers app passwords
besides OAuth (with two-factor sign-in switched on). OAuth requires an application registered with the provider, and
thus a developer account with Microsoft or Google. Whether to register one is an open decision. Until then all
providers work with IMAP/SMTP and an (app) password.
