//! ENIGMA, the password vault (M23, DS-T48 to DS-T53): nothing readable on the disk, a wrong
//! password and a damaged file are told apart and never lead to an empty vault, a failed write
//! leaves the vault as it was, a file changed from outside is never written over, a changed master
//! password shuts the old one out, and entries travel between vaults.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::Path;

use notiz_core::CoreError;
use notiz_core::enigma::format;
use notiz_core::enigma::model::EntryDraft;
use notiz_core::enigma::session::entries_of;
use notiz_core::enigma::{KdfParams, MergeCount, Session, VaultSettings, VaultStore};

const MASTER: &str = "Korrekt-Pferd-Batterie-9";
const OTHER: &str = "Ganz-anderes-Kennwort-7";
/// The weakest parameters a vault may have: keeps the tests fast.
const FAST: KdfParams = KdfParams::MINIMUM;

fn draft(title: &str, username: &str, password: &str) -> EntryDraft {
    let mut draft = EntryDraft::default();
    draft.title = title.into();
    draft.username = username.into();
    draft.password = Some(password.into());
    draft
}

fn store_in(dir: &Path) -> VaultStore {
    VaultStore::new(dir.join("enigma"))
}

/// A vault with two entries, locked again. Returns the ids.
fn vault_with_two_entries(store: &VaultStore) -> (String, String) {
    let mut session = Session::create(store, MASTER, FAST, 1).unwrap();
    let mut bank = draft(
        "Hausbank Beispielstadt",
        "ada.lovelace",
        "Zx9!streng-geheim-Bank",
    );
    bank.url = "https://bank.example/login".into();
    bank.notes = "PIN im Umschlag, Telefon 0123".into();
    bank.totp = Some("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ".into());
    bank.tags = vec!["Geld".into()];
    let bank = session.save_entry(&bank, 2).unwrap();
    let post = session
        .save_entry(
            &draft("Postfach", "ada@example.org", "Qw7#anderes-Geheimnis"),
            3,
        )
        .unwrap();
    (bank, post)
}

/// Every file below `dir`, with its content.
fn all_files(dir: &Path) -> Vec<(String, Vec<u8>)> {
    let mut found = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(current) = stack.pop() {
        for entry in std::fs::read_dir(&current).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                stack.push(path);
            } else {
                found.push((path.display().to_string(), std::fs::read(&path).unwrap()));
            }
        }
    }
    found
}

/// Where `needle` starts in `haystack` (bytes, not characters: the files are not text).
fn position(haystack: &[u8], needle: &str) -> Option<usize> {
    haystack
        .windows(needle.len())
        .position(|window| window == needle.as_bytes())
}

fn contains(haystack: &[u8], needle: &str) -> bool {
    position(haystack, needle).is_some()
}

#[test]
fn ds_t48_a_vault_is_read_back_and_nothing_of_it_is_readable_on_the_disk() {
    let dir = tempfile::tempdir().unwrap();
    let store = store_in(dir.path());
    let (bank, post) = vault_with_two_entries(&store);

    // Locked and unlocked again: everything is there.
    let session = Session::unlock(&store, MASTER).unwrap();
    assert_eq!(session.summaries().len(), 2);
    assert_eq!(
        session.password(&bank).unwrap().as_str(),
        "Zx9!streng-geheim-Bank"
    );
    assert_eq!(session.username(&post).unwrap(), "ada@example.org");
    let detail = session.detail(&bank).unwrap();
    assert_eq!(detail.notes, "PIN im Umschlag, Telefon 0123");
    assert_eq!(detail.summary.tags, ["Geld"]);
    assert!(detail.summary.has_totp);
    assert_eq!(session.totp(&bank, 59).unwrap().code, "287082");
    assert!(session.totp(&post, 59).is_err());
    drop(session);

    // No file – the vault, the states before it, a backup – shows any of the content.
    assert!(
        store
            .copy_to_backups(&dir.path().join("backups/enigma"))
            .unwrap()
    );
    let files = all_files(dir.path());
    assert!(files.len() >= 4, "vault, two earlier states and a backup");
    for (name, bytes) in &files {
        for secret in [
            "Hausbank",
            "Beispielstadt",
            "ada.lovelace",
            "ada@example.org",
            "streng-geheim",
            "anderes-Geheimnis",
            "bank.example",
            "Umschlag",
            "GEZDGNBV",
            "Geld",
            "Postfach",
            MASTER,
        ] {
            assert!(!contains(bytes, secret), "{name} shows {secret:?}");
        }
        // The size says little: the content is padded to whole blocks.
        assert!(
            bytes.len() > 4096 && bytes.len() < 4096 + 1024,
            "{name}: {}",
            bytes.len()
        );
    }
}

#[test]
fn ds_t49_a_wrong_password_and_a_damaged_file_never_give_an_empty_vault() {
    let dir = tempfile::tempdir().unwrap();
    let store = store_in(dir.path());
    vault_with_two_entries(&store);
    let good = std::fs::read(store.path()).unwrap();

    assert!(matches!(
        Session::unlock(&store, "Falsches-Kennwort-123"),
        Err(CoreError::VaultWrongPassword)
    ));
    // Close is not enough either.
    assert!(matches!(
        Session::unlock(&store, "korrekt-Pferd-Batterie-9"),
        Err(CoreError::VaultWrongPassword)
    ));

    // One changed bit in the content, at the start, in the middle and at the very end.
    let header_end = good.len() - 4096 - 16;
    for position in [header_end, header_end + 2000, good.len() - 1] {
        let mut damaged = good.clone();
        damaged[position] ^= 0x01;
        std::fs::write(store.path(), &damaged).unwrap();
        assert!(
            matches!(
                Session::unlock(&store, MASTER),
                Err(CoreError::VaultDamaged(_))
            ),
            "bit at {position}"
        );
    }
    // A changed header (here: the counter of writes) is noticed as well.
    let counter = position(&good, "\"generation\":3").unwrap() + "\"generation\":".len();
    let mut damaged = good.clone();
    damaged[counter] = b'4';
    std::fs::write(store.path(), &damaged).unwrap();
    assert!(matches!(
        Session::unlock(&store, MASTER),
        Err(CoreError::VaultDamaged(_))
    ));

    // Cut off, emptied, or another kind of file.
    for broken in [&good[..good.len() / 2], &b""[..], b"SQLite format 3\0"] {
        std::fs::write(store.path(), broken).unwrap();
        assert!(matches!(
            Session::unlock(&store, MASTER),
            Err(CoreError::VaultDamaged(_))
        ));
        // A vault that cannot be read is never replaced by a new one.
        assert!(Session::create(&store, MASTER, FAST, 9).is_err());
        assert_eq!(std::fs::read(store.path()).unwrap(), broken);
    }

    // The file as it was opens again.
    std::fs::write(store.path(), &good).unwrap();
    assert_eq!(
        Session::unlock(&store, MASTER).unwrap().summaries().len(),
        2
    );
}

#[test]
fn ds_t49_a_vault_of_a_newer_format_or_with_cheap_key_derivation_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let store = store_in(dir.path());
    vault_with_two_entries(&store);
    let good = std::fs::read(store.path()).unwrap();
    let rewrite = |from: &str, to: &str| {
        let start = position(&good, from).unwrap();
        let mut changed = good.clone();
        assert_eq!(from.len(), to.len());
        changed[start..start + from.len()].copy_from_slice(to.as_bytes());
        std::fs::write(store.path(), changed).unwrap();
    };

    rewrite("\"version\":1", "\"version\":9");
    assert!(matches!(
        Session::unlock(&store, MASTER),
        Err(CoreError::VaultTooNew {
            found: 9,
            supported: 1
        })
    ));
    // A file that asks for almost no work per guess is not trusted.
    rewrite("\"memoryKib\":19456", "\"memoryKib\":    8");
    assert!(matches!(
        Session::unlock(&store, MASTER),
        Err(CoreError::VaultDamaged(_))
    ));
}

#[cfg(unix)]
#[test]
fn ds_t50_a_failed_write_leaves_the_vault_and_the_session_as_they_were() {
    use std::os::unix::fs::PermissionsExt;

    let dir = tempfile::tempdir().unwrap();
    let store = store_in(dir.path());
    let (bank, _) = vault_with_two_entries(&store);
    let mut session = Session::unlock(&store, MASTER).unwrap();
    let before = std::fs::read(store.path()).unwrap();
    // Leftovers of an interrupted write (a crash between writing and renaming) disturb nothing.
    std::fs::write(
        dir.path().join("enigma/.notiz-tmp-999-0"),
        b"halb geschrieben",
    )
    .unwrap();

    // The folder turns read-only: nothing can be written.
    let folder = dir.path().join("enigma");
    std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o555)).unwrap();
    let failed = session.save_entry(&draft("Neu", "ada", "Hj4$kommt-nicht-an"), 10);
    let trashed = session.set_trashed(std::slice::from_ref(&bank), true, 11);
    std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert!(failed.is_err() && trashed.is_err());

    // The file is untouched and the session did not take the changes as saved.
    assert_eq!(std::fs::read(store.path()).unwrap(), before);
    assert_eq!(session.summaries().len(), 2);
    assert!(
        session
            .summaries()
            .iter()
            .all(|entry| entry.deleted_at.is_none())
    );

    // Once writing works again, the next change is saved on top of the unchanged state.
    session
        .save_entry(&draft("Neu", "ada", "Hj4$kommt-jetzt-an"), 12)
        .unwrap();
    drop(session);
    let session = Session::unlock(&store, MASTER).unwrap();
    assert_eq!(session.summaries().len(), 3);
}

#[test]
fn ds_t51_a_vault_changed_from_outside_is_never_written_over() {
    let dir = tempfile::tempdir().unwrap();
    let store = store_in(dir.path());
    vault_with_two_entries(&store);
    let mut session = Session::unlock(&store, MASTER).unwrap();

    // Another program (a sync service, a second computer) puts a different vault there.
    let elsewhere = tempfile::tempdir().unwrap();
    let foreign = store_in(elsewhere.path());
    let mut other = Session::create(&foreign, OTHER, FAST, 1).unwrap();
    other
        .save_entry(&draft("Fremd", "bob", "Lm3%von-woanders"), 2)
        .unwrap();
    drop(other);
    let outside = std::fs::read(foreign.path()).unwrap();
    std::fs::write(store.path(), &outside).unwrap();

    assert!(matches!(
        session.save_entry(&draft("Neu", "ada", "Hj4$eigene-Aenderung"), 10),
        Err(CoreError::VaultChangedOutside)
    ));
    assert!(matches!(
        session.set_settings(VaultSettings::default(), 11),
        Err(CoreError::VaultChangedOutside)
    ));
    assert_eq!(std::fs::read(store.path()).unwrap(), outside);

    // The session's own state can be put aside as a file of its own and opens there.
    let rescued = dir.path().join("eigener-stand.enigma");
    session.write_copy(&rescued, 12).unwrap();
    let rescued = entries_of(&std::fs::read(&rescued).unwrap(), MASTER).unwrap();
    assert_eq!(rescued.len(), 2);
}

#[test]
fn ds_t52_a_changed_master_password_shuts_the_old_one_out() {
    let dir = tempfile::tempdir().unwrap();
    let store = store_in(dir.path());
    let (bank, _) = vault_with_two_entries(&store);
    let old_file = std::fs::read(store.path()).unwrap();
    assert_eq!(store.states().unwrap().len(), 2);

    let mut session = Session::unlock(&store, MASTER).unwrap();
    // The current password must be right, the new one good enough.
    assert!(matches!(
        session.change_password("Falsches-Kennwort-123", OTHER, FAST, 20),
        Err(CoreError::VaultWrongPassword)
    ));
    assert!(session.change_password(MASTER, "kurz", FAST, 20).is_err());
    assert!(
        session
            .change_password(MASTER, "passwort123", FAST, 20)
            .is_err()
    );
    assert_eq!(std::fs::read(store.path()).unwrap(), old_file);

    let change = session.change_password(MASTER, OTHER, FAST, 21).unwrap();
    assert_eq!(change.old_states_left, 0);
    assert!(session.is_master_password(OTHER).unwrap());
    assert!(!session.is_master_password(MASTER).unwrap());
    // The session goes on working with the new key.
    session
        .save_entry(&draft("Neu", "ada", "Hj4$nach-dem-Wechsel"), 22)
        .unwrap();
    drop(session);

    assert!(matches!(
        Session::unlock(&store, MASTER),
        Err(CoreError::VaultWrongPassword)
    ));
    let session = Session::unlock(&store, OTHER).unwrap();
    assert_eq!(session.summaries().len(), 3);
    assert_eq!(
        session.password(&bank).unwrap().as_str(),
        "Zx9!streng-geheim-Bank"
    );

    // The states from before the change (they open with the old password) are gone; the only
    // one next to the vault is the first written with the new password.
    let states = store.states().unwrap();
    assert_eq!(states.len(), 1);
    for state in states {
        let bytes = std::fs::read(state).unwrap();
        assert!(matches!(
            entries_of(&bytes, MASTER),
            Err(CoreError::VaultWrongPassword)
        ));
        assert!(entries_of(&bytes, OTHER).is_ok());
    }
    // Everything is made anew: salt, wrapped key and nonces differ, and the encrypted content of
    // the old file shares no stretch of 32 bytes with the new one.
    let old = format::parse(&old_file).unwrap();
    let new = format::parse(&std::fs::read(store.path()).unwrap()).unwrap();
    assert_ne!(old.header.kdf.salt, new.header.kdf.salt);
    assert_ne!(old.header.key.wrapped, new.header.key.wrapped);
    assert_ne!(old.header.key.nonce, new.header.key.nonce);
    assert_ne!(old.header.data.nonce, new.header.data.nonce);
    let shared = old
        .ciphertext
        .windows(32)
        .step_by(7)
        .any(|window| new.ciphertext.windows(32).any(|other| other == window));
    assert!(!shared);
}

#[test]
fn ds_t53_entries_travel_between_vaults_and_from_csv_files() {
    let dir = tempfile::tempdir().unwrap();
    let store = store_in(dir.path());
    let (bank, _) = vault_with_two_entries(&store);
    let mut session = Session::unlock(&store, MASTER).unwrap();

    // Export: an encrypted copy, opened elsewhere with the same master password.
    let exported = dir.path().join("export.enigma");
    session.write_copy(&exported, 30).unwrap();
    assert!(!contains(&std::fs::read(&exported).unwrap(), "Hausbank"));
    let elsewhere = tempfile::tempdir().unwrap();
    let second = store_in(elsewhere.path());
    let mut other = Session::create(&second, OTHER, FAST, 1).unwrap();
    let count = other
        .merge(
            entries_of(&std::fs::read(&exported).unwrap(), MASTER).unwrap(),
            31,
        )
        .unwrap();
    assert_eq!(
        count,
        MergeCount {
            added: 2,
            updated: 0,
            unchanged: 0
        }
    );
    assert!(matches!(
        entries_of(&std::fs::read(&exported).unwrap(), OTHER),
        Err(CoreError::VaultWrongPassword)
    ));

    // Changed there, merged back: the newer entry wins, the rest stays.
    let mut changed = draft(
        "Hausbank Beispielstadt",
        "ada.lovelace",
        "Rt6&neues-Bank-Kennwort",
    );
    changed.id = Some(bank.clone());
    other.save_entry(&changed, 40).unwrap();
    other.write_copy(&exported, 41).unwrap();
    let count = session
        .merge(
            entries_of(&std::fs::read(&exported).unwrap(), OTHER).unwrap(),
            42,
        )
        .unwrap();
    assert_eq!(
        count,
        MergeCount {
            added: 0,
            updated: 1,
            unchanged: 1
        }
    );
    assert_eq!(
        session.password(&bank).unwrap().as_str(),
        "Rt6&neues-Bank-Kennwort"
    );
    assert_eq!(
        session.old_password(&bank, 0).unwrap().as_str(),
        "Zx9!streng-geheim-Bank"
    );
    // Merging the same again changes nothing and writes nothing.
    let written = session.generation();
    session
        .merge(
            entries_of(&std::fs::read(&exported).unwrap(), OTHER).unwrap(),
            43,
        )
        .unwrap();
    assert_eq!(session.generation(), written);

    // A browser's CSV export; reading it twice adds nothing twice.
    let csv = "name,url,username,password\n\
        Shop,https://shop.example,ada,Vb2*aus-dem-Browser\n\
        Forum,https://forum.example,ada,Nm5+auch-neu\n";
    let count = session.import_csv(csv.as_bytes(), 50).unwrap();
    assert_eq!(
        count,
        MergeCount {
            added: 2,
            updated: 0,
            unchanged: 0
        }
    );
    let count = session.import_csv(csv.as_bytes(), 51).unwrap();
    assert_eq!(
        count,
        MergeCount {
            added: 0,
            updated: 0,
            unchanged: 2
        }
    );
    drop(session);
    assert_eq!(
        Session::unlock(&store, MASTER).unwrap().summaries().len(),
        4
    );
}

#[test]
fn deleting_and_settings_survive_locking() {
    let dir = tempfile::tempdir().unwrap();
    let store = store_in(dir.path());
    let (bank, post) = vault_with_two_entries(&store);
    let mut session = Session::unlock(&store, MASTER).unwrap();
    session
        .set_trashed(std::slice::from_ref(&bank), true, 60)
        .unwrap();
    // Only what lies in the trash can be removed for good.
    assert!(session.purge(std::slice::from_ref(&post), 61).is_err());
    session
        .set_settings(
            VaultSettings {
                auto_lock_minutes: 15,
                lock_on_leave: false,
                clipboard_seconds: 2,
            },
            62,
        )
        .unwrap();
    drop(session);

    let mut session = Session::unlock(&store, MASTER).unwrap();
    let settings = session.settings();
    // Out-of-range values were brought into range.
    assert_eq!(
        (
            settings.auto_lock_minutes,
            settings.lock_on_leave,
            settings.clipboard_seconds
        ),
        (15, false, 5)
    );
    let trashed: Vec<_> = session
        .summaries()
        .into_iter()
        .filter(|entry| entry.deleted_at.is_some())
        .collect();
    assert_eq!(trashed.len(), 1);
    assert_eq!(session.purge(std::slice::from_ref(&bank), 63).unwrap(), 1);
    drop(session);
    assert_eq!(
        Session::unlock(&store, MASTER).unwrap().summaries().len(),
        1
    );
}

#[test]
fn a_weak_master_password_is_not_taken_for_a_new_vault() {
    let dir = tempfile::tempdir().unwrap();
    let store = store_in(dir.path());
    for weak in [
        "",
        "kurz",
        "passwort1",
        "1234567890",
        "aaaaaaaaaaaa",
        "Sommer2024!",
        "passwort123456",
    ] {
        assert!(Session::create(&store, weak, FAST, 1).is_err(), "{weak:?}");
    }
    assert!(!store.exists());
    assert!(matches!(
        Session::unlock(&store, MASTER),
        Err(CoreError::Vault(_))
    ));
}

#[test]
fn ds_t54_the_vault_is_backed_up_and_moves_with_its_workspace() {
    use notiz_core::relocate::copy_closed_workspace;
    use notiz_core::workspace::Workspace;

    let dir = tempfile::tempdir().unwrap();
    let home = dir.path().join("arbeitsbereich");
    let journal = dir.path().join("journal");
    let workspace = Workspace::open(&home, &journal).unwrap();
    // No vault yet: nothing to back up, and no folder is made for it.
    assert!(!workspace.backup_vault(workspace.dir()).unwrap());
    assert!(!home.join("backups/enigma").exists());

    let (bank, _) = vault_with_two_entries(&workspace.vault());
    assert_eq!(workspace.vault().path(), home.join("enigma/vault.enigma"));
    // Each state once, here and at a second place; the copies open like the vault.
    let second = dir.path().join("zweiter-ort");
    assert!(workspace.backup_vault(workspace.dir()).unwrap());
    assert!(!workspace.backup_vault(workspace.dir()).unwrap());
    assert!(workspace.backup_vault(&second).unwrap());
    for root in [&home, &second] {
        let copies = VaultStore::backups_in(&root.join("backups/enigma")).unwrap();
        assert_eq!(copies.len(), 1);
        let entries = entries_of(&std::fs::read(&copies[0]).unwrap(), MASTER).unwrap();
        assert_eq!(entries.len(), 2);
    }

    // After a new master password the older copies can be removed, the current state stays.
    let mut session = Session::unlock(&workspace.vault(), MASTER).unwrap();
    session.change_password(MASTER, OTHER, FAST, 70).unwrap();
    drop(session);
    workspace.backup_vault(workspace.dir()).unwrap();
    assert_eq!(
        workspace.remove_old_vault_backups(workspace.dir()).unwrap(),
        1
    );
    let left = VaultStore::backups_in(&home.join("backups/enigma")).unwrap();
    assert_eq!(left.len(), 1);
    assert!(entries_of(&std::fs::read(&left[0]).unwrap(), OTHER).is_ok());

    // The search knows nothing of the vault.
    workspace.flush_search_index();
    for word in ["Hausbank", "lovelace", "Postfach", "geheim"] {
        assert!(workspace.search(word, 10).unwrap().is_empty(), "{word}");
    }

    // Moving the workspace takes the vault along.
    workspace.close().unwrap();
    let moved = dir.path().join("neuer-ort");
    copy_closed_workspace(&home, &moved).unwrap();
    let workspace = Workspace::open(&moved, &journal).unwrap();
    let session = Session::unlock(&workspace.vault(), OTHER).unwrap();
    assert_eq!(
        session.password(&bank).unwrap().as_str(),
        "Zx9!streng-geheim-Bank"
    );
    drop(session);
    workspace.close().unwrap();
}

#[test]
fn ds_t59_mail_accounts_live_in_the_vault_and_their_passwords_never_show() {
    use notiz_core::mail::account::{AccountDraft, Server};

    let dir = tempfile::tempdir().unwrap();
    let store = store_in(dir.path());
    let mut session = Session::create(&store, MASTER, FAST, 1).unwrap();
    assert!(
        session.mail_key().is_none(),
        "no key before the first account"
    );

    let mut draft = AccountDraft::default();
    draft.name = "Privat".into();
    draft.display_name = "Ada Lovelace".into();
    draft.address = "ada@mail.example".into();
    draft.username = "ada@mail.example".into();
    draft.password = Some("Postfach-Kennwort-42".into());
    draft.imap = Server {
        host: "imap.mail.example".into(),
        port: 993,
        ..Server::default()
    };
    draft.smtp = Server {
        host: "smtp.mail.example".into(),
        port: 465,
        ..Server::default()
    };
    let account = session.mail_account_from_draft(&draft, 2).unwrap();
    let id = account.id.clone();
    assert!(
        session.mail_accounts().is_empty(),
        "checking a draft saves nothing"
    );
    session.store_mail_account(account, 2).unwrap();
    let key = session.mail_key().unwrap();
    drop(session);

    // Unlocked again: the account, its password and the same store key are there.
    let mut session = Session::unlock(&store, MASTER).unwrap();
    let views = session.mail_accounts();
    assert_eq!(views.len(), 1);
    assert_eq!(views[0].address, "ada@mail.example");
    assert_eq!(
        session.mail_account(&id).unwrap().password.as_str(),
        "Postfach-Kennwort-42"
    );
    assert_eq!(session.mail_key().unwrap().bytes(), key.bytes());

    // Saving it again without a password keeps the stored one.
    draft.id = Some(id.clone());
    draft.password = None;
    draft.name = "Privat neu".into();
    let changed = session.mail_account_from_draft(&draft, 3).unwrap();
    assert_eq!(changed.password.as_str(), "Postfach-Kennwort-42");
    session.store_mail_account(changed, 3).unwrap();
    assert_eq!(session.mail_accounts()[0].name, "Privat neu");

    for (name, bytes) in all_files(dir.path()) {
        for secret in ["Postfach-Kennwort", "ada@mail.example", "imap.mail.example"] {
            assert!(!contains(&bytes, secret), "{name} shows {secret:?}");
        }
    }

    session.remove_mail_account(&id, 4).unwrap();
    assert!(session.mail_accounts().is_empty());
    assert!(session.remove_mail_account(&id, 5).is_err());
}
