//! Matching one folder of the store with the server (docs/MAIL.md §4). The network part
//! ([`fetch`]) only reads from the server and returns what changed; the store takes it over in
//! one transaction ([`super::cache::MailCache::apply`]). Keeping the two apart lets the network
//! part run on the async runtime while the database stays on its own thread.

use std::collections::HashSet;

use super::cache::FolderState;
use super::imap::Imap;
use super::parse::{self, Summary};
use crate::error::CoreError;

/// A mail new to the store.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewMessage {
    pub uid: u32,
    pub flags: u8,
    pub received: i64,
    pub size: u32,
    pub summary: Summary,
}

/// What changed in a folder since the store last saw it.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct FolderUpdate {
    pub uid_validity: u32,
    /// Mails in the folder on the server.
    pub total: u32,
    /// The UIDs of the store are worthless (new UIDVALIDITY): everything known goes.
    pub reset: bool,
    pub removed: Vec<u32>,
    /// Known mails whose flags changed.
    pub flags: Vec<(u32, u8)>,
    pub new: Vec<NewMessage>,
}

/// What to fetch, decided from the UIDs on the server and those in the store: the newest
/// `wanted` mails are kept; known mails gone from the server are removed.
pub fn plan(state: &FolderState, uid_validity: u32, on_server: &HashSet<u32>) -> Plan {
    let reset = state.uid_validity != uid_validity;
    let known = |uid: &u32| !reset && state.known.contains_key(uid);
    let mut newest: Vec<u32> = on_server.iter().copied().collect();
    newest.sort_unstable_by(|a, b| b.cmp(a));
    newest.truncate(state.wanted as usize);
    let missing = newest.into_iter().filter(|uid| !known(uid)).collect();
    let (mut present, mut removed): (Vec<u32>, Vec<u32>) = if reset {
        (Vec::new(), Vec::new())
    } else {
        state.known.keys().partition(|uid| on_server.contains(uid))
    };
    present.sort_unstable();
    removed.sort_unstable();
    Plan {
        reset,
        missing,
        present,
        removed,
    }
}

/// See [`plan`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Plan {
    pub reset: bool,
    /// New mails whose heads are fetched, newest first.
    pub missing: Vec<u32>,
    /// Known mails still on the server, whose flags are compared.
    pub present: Vec<u32>,
    pub removed: Vec<u32>,
}

/// Reads from the server what changed in `folder` since the store saw it as `state`.
pub async fn fetch(
    imap: &mut Imap,
    folder: &str,
    state: &FolderState,
) -> Result<FolderUpdate, CoreError> {
    let selected = imap.select(folder).await?;
    let on_server = imap.uids(folder).await?;
    let plan = plan(state, selected.uid_validity, &on_server);
    let flags = if plan.present.is_empty() {
        Vec::new()
    } else {
        imap.flags(folder, &plan.present)
            .await?
            .into_iter()
            .filter(|(uid, bits)| state.known.get(uid) != Some(bits))
            .collect()
    };
    let new = if plan.missing.is_empty() {
        Vec::new()
    } else {
        imap.headers(folder, &plan.missing)
            .await?
            .into_iter()
            .map(|head| NewMessage {
                summary: parse::summary(&head.header),
                uid: head.uid,
                flags: head.flags,
                received: head.received,
                size: head.size,
            })
            .collect()
    };
    Ok(FolderUpdate {
        uid_validity: selected.uid_validity,
        total: u32::try_from(on_server.len()).unwrap_or(u32::MAX),
        reset: plan.reset,
        removed: plan.removed,
        flags,
        new,
    })
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;

    fn state(uid_validity: u32, wanted: u32, known: &[u32]) -> FolderState {
        FolderState {
            uid_validity,
            wanted,
            known: known.iter().map(|&uid| (uid, 0)).collect::<HashMap<_, _>>(),
        }
    }

    #[test]
    fn the_newest_mails_are_fetched_and_vanished_ones_removed() {
        let server: HashSet<u32> = (1..=10).collect();
        let plan = plan(&state(5, 4, &[8, 9, 11]), 5, &server);
        assert!(!plan.reset);
        assert_eq!(plan.missing, [10, 7]);
        assert_eq!(plan.present, [8, 9]);
        assert_eq!(plan.removed, [11]);
    }

    #[test]
    fn a_new_uidvalidity_starts_over() {
        let server: HashSet<u32> = (1..=3).collect();
        let plan = plan(&state(5, 500, &[1, 2, 3]), 6, &server);
        assert!(plan.reset);
        assert_eq!(plan.missing, [3, 2, 1]);
        assert!(plan.present.is_empty());
        assert!(plan.removed.is_empty());
    }

    #[test]
    fn an_empty_folder_empties_the_store() {
        let plan = plan(&state(5, 500, &[1, 2]), 5, &HashSet::new());
        assert!(plan.missing.is_empty());
        assert_eq!(plan.removed, [1, 2]);
    }
}
