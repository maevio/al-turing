# ENIGMA – the password manager

M23, D-106. ENIGMA is an area of the app: an encrypted vault for credentials that belongs to the workspace but lives
apart from pages, search, versions and the archive export. The name recalls the machine whose cipher Turing broke – here
it protects. The interface calls it simply “password manager” (D-113).

## 1. What ENIGMA does

- Create the vault with **one master password**, unlock, lock; change the master password.
- Entries: title, user name, password, address, note, tags, favourite, optionally a one-time code (TOTP, RFC 6238).
  Earlier passwords of an entry stay in its history (the last 10).
- Password generator (length, character classes, without easily confused characters) and a strength estimate.
- Health check: weak, reused and old passwords.
- Copying to the clipboard with automatic clearing; showing only on request.
- Automatic locking after a time, when leaving the area, when switching the workspace and when quitting.
- A trash inside the vault; permanent deletion only after a confirmation.
- Import from browser CSV files and from another vault; export as an encrypted vault file.
- Safety copies: earlier states beside the vault and copies with every backup of the workspace.

Not included: filling in browsers or other programs, checks against lists of leaked passwords (would need the network),
passkeys, sharing with other people.

## 2. Threat model

**Protected:** everything in the vault – including titles, user names, addresses and the number of entries.

| Attacker | Protection |
|---|---|
| Someone gets hold of the vault file (a lost computer without disk encryption, a backup, a cloud folder, a USB stick) | The file is encrypted completely. Without the master password only guessing remains; every attempt costs a lot of computing time **and** 128 MiB of memory through Argon2id. A good master password is practically impossible to guess – a weak one is not. |
| Someone changes the file (deliberately or through a disk error) | Every change to header or content is detected when unlocking (authenticated encryption); a damaged vault is never treated as empty and never overwritten. |
| Someone sits down briefly at the unlocked computer | Locking after a time (default 5 minutes without input; a closed lid counts), when leaving the area and by button; passwords are hidden; the clipboard is cleared (default 30 seconds). Wrong master passwords are delayed increasingly – when unlocking as well as when changing it. |
| Other parts of the app | Search, versions, backlinks, archive and Markdown export never see the vault. The UI receives passwords only for an entry being shown or edited; copying happens without passing through the UI. |
| The network | ENIGMA opens no connection. |

**Not protected against:**
- Malware or people with access to the running, unlocked user account (key loggers, reading memory, screen recording).
  No password manager helps against that.
- Programs that record the clipboard while a password is on it. The app asks the system to keep the entry out of the
  clipboard history; it cannot guarantee it.
- A forgotten master password: there is **no back door and no recovery**. This is stated prominently when creating the
  vault.
- Memory swapped to disk (swap, hibernation). Keys and plain text are overwritten when locking; what the operating
  system swapped out before is beyond the app's control. Recommendation: switch on the system's disk encryption.
- Old copies after a password change: backups made before the change can still be opened with the **old** master
  password. The app removes the earlier states beside the vault when the password changes; backups on request (§6).
  Removed files are deleted, not overwritten (which could not be guaranteed on SSDs anyway).
- Rollback: whoever can replace the vault file can put back an **older, genuine** state. While the app has the vault
  open this is detected (§5); at the next unlock it is not.
- Bugs in the UI: an injected script in the window could request passwords while the vault is **unlocked**. Against
  this stand the strict content security policy, the absence of network access and foreign content – and the fact that
  the vault is open only while it is needed (locking when leaving the area is the default).

## 3. Cryptography

Only reviewed, widely used schemes from maintained libraries under free licenses (RustCrypto, MIT/Apache-2.0) – no
invented scheme, no own implementation of an algorithm.

| Purpose | Scheme | Library |
|---|---|---|
| Key from the master password | **Argon2id** (version 1.3), 128 MiB, 3 passes, 1 lane, 16-byte salt, 32-byte output (about a quarter of a second) | `argon2` |
| Authenticated encryption | **XChaCha20-Poly1305** (256-bit key, 192-bit nonce, 128-bit tag) | `chacha20poly1305` |
| Randomness (keys, salt, nonces, generator) | The operating system's random source | `getrandom` |
| One-time codes | HMAC-SHA-1/-256/-512 according to RFC 6238 | `hmac`, `sha1`, `sha2` |
| Overwriting secrets in memory | | `zeroize` |

Flow:
1. The master password is brought into Unicode normal form NFC (the same input on every system).
2. Argon2id derives the **password key** from it. The parameters are stored in the file header; when reading, upper
   limits apply (at most 1 GiB, 20 passes, 8 lanes) so a crafted file cannot paralyse the computer, and lower limits (at
   least 19 MiB and 2 passes) so it cannot weaken the derivation.
3. The vault content is encrypted with a random **data key**; the data key, encrypted with the password key, is stored
   in the header.
4. Every save uses a new random nonce (with 192 bits a repetition is ruled out). The header is part of the tag as
   additional data: header and content belong together inseparably.
5. Changing the master password creates new salt, password key **and data key**; the content is encrypted again. Whoever
   knows the old password and an old file cannot read a new file with them.

Before encryption the plain text is padded to a multiple of 4,096 bytes: the file size reveals the number of entries
only roughly.

## 4. Storage

```
<workspace>/
  enigma/
    vault.enigma              the vault
    vault-<ms>-<counter>-<checksum>.enigma …   the 5 states before it (same encryption)
  backups/enigma/
    vault-<ms>-<counter>-<checksum>.enigma …   a copy with every backup of the workspace (the newest 20)
```

The vault moves with the workspace (change of folder, copy to the second location). It is **not** in the database, the
search index, versions or the archive and Markdown export.

File format (version 1):

| Bytes | Content |
|---|---|
| 0–7 | Magic `ALTENIGM` |
| 8–11 | Length *n* of the header (32 bits, little endian, at most 64 KiB) |
| 12 … 12+*n* | Header as JSON: `version`, `kdf` (scheme, memory, passes, lanes, salt), `key` (nonce, encrypted data key), `data` (nonce), `generation`, `writtenAt` |
| Rest | Encrypted content with tag |

Content (plain text, JSON): `version`, `entries` (see §1; deleted ones carry `deletedAt`), `settings` (lock time,
locking when leaving, time until the clipboard is cleared). Since content version 2 (mail, D-115) also `mailAccounts`
(accounts with servers and passwords) and `mailKey` (a random 256-bit key of the mail cache, [MAIL.md](MAIL.md) §4).
Version 2 is written only if mail parts exist; a vault without them stays version 1 and thus readable by older app
versions. A file with a higher format version is neither opened nor overwritten.

## 5. Data safety

- Writing is atomic only (`atomic::write`): a crash leaves the old or the new vault, never a mixture. Before every write
  the previous state is put beside it as `vault-<state>.enigma`.
- A change counts as saved only once the file is on disk; if that fails, the vault in memory stays at the old state and
  the UI shows the error.
- If another program changed the file since the app read it (for example a sync service), the app does not write over
  it but reports it; its own state can then be saved as a file of its own.
- A vault that cannot be read is never replaced: creating one is possible only if no vault file exists.
- Deleting moves an entry into the vault's trash; it is removed permanently only after a confirmation.
- When the master password changes, the newly encrypted file is decrypted on trial with the new password **before**
  writing; an error up to then means the previous password stays valid. Once the file is written the new one applies –
  anything that fails afterwards (removing earlier states or backup copies) is reported by the UI as a notice, never as
  “nothing changed”. Earlier states are removed only if the file on disk is exactly the one written.
- Entries from another vault file or a CSV file must respect the same limits as typed ones (field lengths, tags,
  history); otherwise nothing is taken over. Import files are limited to 64 MiB (CSV) and 256 MiB (vault).
- If the vault is damaged, the database backup still runs (also to the second location); the problem appears in the
  settings.
- Copies of the vault are named after time, counter and checksum (`vault-<ms>-<counter>-<checksum>.enigma`): a new vault
  never overwrites the copies of an earlier one.

A vault file above 256 MiB is not read but reported as damaged.

Tests: catalogue DS-T48 to DS-T54 ([TESTING.md](TESTING.md)), UI flows in `e2e/web/enigma.spec.ts`, the real commands
with `npm run e2e:app:enigma` (afterwards the whole data folder is searched for plain text).

## 6. Locking, clipboard, safety copies

- **Unlocked**, the Rust core holds the data key and the entries in memory; locking overwrites them. Every access checks
  the lock time itself, and a watchdog in Rust locks every two seconds if nobody accesses the vault – the lock does not
  depend on a timer in the UI. Inactivity is measured with the monotonic clock **and** the wall clock (the larger value
  wins): during sleep the monotonic clock stops on some systems, and a closed laptop should not wake up unlocked.
- **Clipboard:** copying runs in Rust. After the configured time the clipboard is cleared if it still holds the same
  content; likewise when the app quits.
- **Locking when leaving** waits while an entry is being edited – a new, unsaved password would otherwise be lost. The
  lock after a time applies even then.
- **Wrong input:** from the third wrong master password on the waiting time grows (2, 4, 8 … at most 60 seconds); this
  also applies to the current password in the dialog “Change master password”.
- **Backups:** with every backup of the workspace the vault, if changed, is copied to `backups/enigma/` and mirrored to
  the second location. Restoring: read the vault file through “Import vault” or put it back as `vault.enigma`.
- **After a password change** the dialog offers to delete the older safety copies of the vault (they still open with
  the old password). Without a confirmation everything stays.

## 7. Import and export

- **CSV from browsers** (columns such as `name`/`title`, `url`, `username`, `password`, `note`/`notes`, `OTPAuth`): the
  file is plain text. The import points this out and recommends deleting it afterwards; the app does not delete it
  itself.
- **Another vault** (`.enigma`): opened with its master password; entries are merged (same ID: the most recently changed
  wins; the source file stays unchanged).
- **Export:** always encrypted, as a copy of the vault. There is deliberately no plain-text export.

## 8. Code

- `crates/notiz-core/src/enigma/` – all domain logic without Tauri: `crypto` (keys, encryption), `format` (file), `model`
  (entries), `store` (reading, writing, states), `session` (the unlocked vault), `generator`, `strength`, `totp`,
  `transfer` (import, export).
- `src-tauri/src/commands/enigma.rs` – commands, lock time and watchdog, waiting time after failed attempts, clipboard.
- `src/features/enigma/` – UI (`EnigmaView`, `LockScreen`, `VaultScreen`, `EntryPanel`, `EntryForm`,
  `PasswordGenerator`, `VaultDialogs`; `useVault` follows the lock state, `enigmaModel` filters and sorts);
  `src/core/ipc/enigma.ts` – the only place with `invoke`; `src/test/fakeEnigma.ts` – a stand-in for web mode (nothing
  is encrypted there).

## 9. What the UI gets to see

| Command | Returns |
|---|---|
| `enigma_entries` | Title, user name, address, tags, strength (0–4), “reused” – **no** password, no note |
| `enigma_entry` | Additionally the note and when earlier passwords were replaced |
| `enigma_reveal` | The password of one entry (to show or edit it); the view hides it again after 30 seconds |
| `enigma_copy` | Nothing – copying happens in Rust |
| `enigma_totp` | The current one-time code, never the secret behind it |
