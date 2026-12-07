//! DS-T11: whatever order (and however often) updates reach the log, loading yields the same document.
//!
//! Three simulated devices edit one text; some edits are passed on to the other devices, so later
//! updates depend on earlier ones. The log then receives all updates shuffled and partly duplicated.
//! Run longer with e.g. PROPTEST_CASES=2000.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::migrations;
use notiz_core::update_log::{self, DocKind};
use proptest::prelude::*;
use rusqlite::Connection;
use yrs::updates::decoder::Decode;
use yrs::{Doc, GetString, Text, Transact, Update};

#[derive(Debug, Clone)]
enum Edit {
    Insert {
        device: usize,
        position: u32,
        character: char,
    },
    Delete {
        device: usize,
        position: u32,
    },
}

#[derive(Debug, Clone)]
struct Step {
    edit: Edit,
    /// Whether the resulting update is passed on to the other devices right away.
    share: bool,
}

fn step() -> impl Strategy<Value = Step> {
    let insert = (0..3usize, any::<u32>(), prop::char::range('a', 'z')).prop_map(
        |(device, position, character)| Edit::Insert {
            device,
            position,
            character,
        },
    );
    let delete =
        (0..3usize, any::<u32>()).prop_map(|(device, position)| Edit::Delete { device, position });
    (prop_oneof![3 => insert, 1 => delete], any::<bool>())
        .prop_map(|(edit, share)| Step { edit, share })
}

/// Executes the steps on three devices and returns every produced update in creation order.
fn produce_updates(steps: &[Step]) -> Vec<Vec<u8>> {
    let devices: Vec<Doc> = (1..=3).map(Doc::with_client_id).collect();
    let mut updates = Vec::new();
    for step in steps {
        let (device, update) = match step.edit {
            Edit::Insert {
                device,
                position,
                character,
            } => {
                let doc = &devices[device];
                let text = doc.get_or_insert_text("t");
                let mut txn = doc.transact_mut();
                let length = text.len(&txn);
                text.insert(&mut txn, position % (length + 1), &character.to_string());
                (device, txn.encode_update_v1())
            }
            Edit::Delete { device, position } => {
                let doc = &devices[device];
                let text = doc.get_or_insert_text("t");
                let mut txn = doc.transact_mut();
                let length = text.len(&txn);
                if length == 0 {
                    continue;
                }
                text.remove_range(&mut txn, position % length, 1);
                (device, txn.encode_update_v1())
            }
        };
        if step.share {
            for (index, other) in devices.iter().enumerate() {
                if index != device {
                    let mut txn = other.transact_mut();
                    txn.apply_update(Update::decode_v1(&update).unwrap())
                        .unwrap();
                }
            }
        }
        updates.push(update);
    }
    updates
}

fn text_after(updates: &[Vec<u8>]) -> String {
    let doc = Doc::new();
    let text = doc.get_or_insert_text("t");
    {
        let mut txn = doc.transact_mut();
        for update in updates {
            txn.apply_update(Update::decode_v1(update).unwrap())
                .unwrap();
        }
    }
    text.get_string(&doc.transact())
}

fn text_from_log(updates: &[Vec<u8>]) -> String {
    let mut conn = Connection::open_in_memory().unwrap();
    migrations::run(&mut conn).unwrap();
    update_log::create_doc(&conn, "doc", DocKind::Page).unwrap();
    for update in updates {
        update_log::append(&mut conn, "doc", std::slice::from_ref(update), "device").unwrap();
    }
    let doc = update_log::load_doc(&conn, "doc").unwrap();
    let text = doc.get_or_insert_text("t");
    text.get_string(&doc.transact())
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    #[test]
    fn any_order_and_duplicates_give_the_same_document(
        steps in prop::collection::vec(step(), 1..40),
        sort_keys in prop::collection::vec(any::<u32>(), 40),
        duplicates in prop::collection::vec(any::<bool>(), 40),
    ) {
        let updates = produce_updates(&steps);
        let expected = text_after(&updates);

        // Shuffle by random keys, then repeat some updates (duplicates must be harmless).
        let mut order: Vec<usize> = (0..updates.len()).collect();
        order.sort_by_key(|&index| sort_keys[index % sort_keys.len()]);
        let mut delivered: Vec<Vec<u8>> = Vec::new();
        for &index in &order {
            delivered.push(updates[index].clone());
            if duplicates[index % duplicates.len()] {
                delivered.push(updates[index].clone());
            }
        }

        prop_assert_eq!(text_from_log(&delivered), expected);
    }
}
