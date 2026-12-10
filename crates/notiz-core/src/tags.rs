//! Page tags in the workspace document (D-144): `tagDefs` (tag id → name, color, createdAt and
//! deletedAt once deleted) and `pageTags` (`<pageId>:<tagId>` → time of tagging). The frontend keeps
//! them (src/features/workspace/tags.ts); the core reads them for the Markdown export and adds them
//! for an import, by the same rules.

use std::collections::{BTreeMap, HashMap};

use serde_json::Value;
use unicode_normalization::UnicodeNormalization;
use yrs::{Any, Doc, Map, MapPrelim, Out, ReadTxn, Transact};

use crate::error::CoreError;
use crate::update_log;

const DEFS: &str = "tagDefs";
const ASSIGNED: &str = "pageTags";
/// Longest name of a tag, in characters.
pub const NAME_MAX: usize = 60;

/// A name as a tag has it: single spaces, none at the ends, at most `NAME_MAX` characters.
pub fn clean_name(name: &str) -> String {
    let spaced = name.split_whitespace().collect::<Vec<_>>().join(" ");
    spaced
        .chars()
        .take(NAME_MAX)
        .collect::<String>()
        .trim()
        .to_owned()
}

/// What makes two names the same tag: neither letter case nor the Unicode form counts.
pub fn name_key(name: &str) -> String {
    clean_name(name).nfc().collect::<String>().to_lowercase()
}

/// The id of a new tag, the same on every device for the same name: FNV-1a (64 bits) over the
/// UTF-16 units of its key, as in the frontend.
fn derived_id(name: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for unit in name_key(name).encode_utf16() {
        hash ^= u64::from(unit);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("tag-{hash:016x}")
}

/// The tags of every page, by name and sorted, from the workspace maps of an export (`tagDefs` and
/// `pageTags` as JSON). Deleted tags do not count.
pub fn names_by_page(maps: &BTreeMap<String, Value>) -> BTreeMap<String, Vec<String>> {
    let Some(Value::Object(defs)) = maps.get(DEFS) else {
        return BTreeMap::new();
    };
    let names: HashMap<&str, &str> = defs
        .iter()
        .filter_map(|(id, entry)| {
            let fields = entry.get("$map")?;
            if fields.get("deletedAt").is_some_and(Value::is_number) {
                return None;
            }
            let name = fields.get("name")?.as_str()?;
            (!name.trim().is_empty()).then_some((id.as_str(), name))
        })
        .collect();
    let Some(Value::Object(assigned)) = maps.get(ASSIGNED) else {
        return BTreeMap::new();
    };
    let mut found: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for key in assigned.keys() {
        // Tag ids never hold a colon: the last one separates page and tag.
        let Some((page, tag)) = key.rsplit_once(':') else {
            continue;
        };
        if let Some(name) = names.get(tag).filter(|_| !page.is_empty()) {
            found
                .entry(page.to_owned())
                .or_default()
                .push((*name).to_owned());
        }
    }
    for list in found.values_mut() {
        list.sort_by_cached_key(|name| (name.to_lowercase(), name.clone()));
    }
    found
}

/// Gives pages their tags by name and returns the change to the workspace document. A tag that is
/// not deleted and has the same name is used; otherwise a new one is made, grey like in the app.
pub fn tag_pages_update(
    tree: &Doc,
    tagged: &[(&str, &[String])],
    now: i64,
) -> Result<Vec<u8>, CoreError> {
    let before = tree.transact().state_vector();
    let defs = tree.get_or_insert_map(DEFS);
    let assigned = tree.get_or_insert_map(ASSIGNED);
    {
        let mut txn = tree.transact_mut();
        let mut by_key: HashMap<String, String> = HashMap::new();
        for (id, entry) in defs.iter(&txn) {
            let Out::YMap(entry) = entry else { continue };
            let deleted = matches!(entry.get(&txn, "deletedAt"), Some(Out::Any(Any::Number(_))));
            if let (false, Some(Out::Any(Any::String(name)))) = (deleted, entry.get(&txn, "name")) {
                by_key
                    .entry(name_key(&name))
                    .or_insert_with(|| id.to_owned());
            }
        }
        let time = now as f64;
        for (page, names) in tagged {
            for name in names.iter().map(|name| clean_name(name)) {
                if name.is_empty() {
                    continue;
                }
                let key = name_key(&name);
                let id = match by_key.get(&key) {
                    Some(id) => id.clone(),
                    None => {
                        let derived = derived_id(&name);
                        // The derived id may belong to a deleted tag of this name already.
                        let id = if defs.contains_key(&txn, &derived) {
                            format!("tag-{}", update_log::new_id())
                        } else {
                            derived
                        };
                        let entry = defs.insert(&mut txn, id.as_str(), MapPrelim::default());
                        entry.insert(&mut txn, "name", name.as_str());
                        entry.insert(&mut txn, "color", "gray");
                        entry.insert(&mut txn, "createdAt", time);
                        by_key.insert(key, id.clone());
                        id
                    }
                };
                let assignment = format!("{page}:{id}");
                if !assigned.contains_key(&txn, &assignment) {
                    assigned.insert(&mut txn, assignment, time);
                }
            }
        }
    }
    let txn = tree.transact();
    Ok(txn.encode_state_as_update_v1(&before))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use yrs::Update;
    use yrs::updates::decoder::Decode;

    #[test]
    fn names_are_cleaned_and_compared_like_in_the_frontend() {
        assert_eq!(clean_name("  Projekt \t  Alpha \n"), "Projekt Alpha");
        assert_eq!(clean_name(&"x".repeat(70)).chars().count(), NAME_MAX);
        assert_eq!(name_key("ÄRGER"), name_key("a\u{308}rger"));
        // The same ids as src/features/workspace/tags.ts derives (FNV-1a of "urlaub", 64 bits).
        assert_eq!(derived_id(" Urlaub "), "tag-bd9a41457c2f8f1e");
        assert_eq!(derived_id("URLAUB"), derived_id("urlaub"));
    }

    #[test]
    fn reads_the_live_tags_of_each_page_sorted_by_name() {
        let maps = BTreeMap::from([
            (
                DEFS.to_owned(),
                json!({
                    "t1": {"$map": {"name": "urlaub", "color": "blue"}},
                    "t2": {"$map": {"name": "Arbeit"}},
                    "t3": {"$map": {"name": "Alt", "deletedAt": 5.0}},
                }),
            ),
            (
                ASSIGNED.to_owned(),
                json!({"p1:t1": 1.0, "p1:t2": 2.0, "p1:t3": 3.0, "p2:t9": 4.0, "kaputt": 5.0}),
            ),
        ]);
        let found = names_by_page(&maps);
        assert_eq!(found.len(), 1);
        assert_eq!(found["p1"], vec!["Arbeit", "urlaub"]);
    }

    #[test]
    fn tagging_uses_a_tag_of_the_same_name_or_makes_one() {
        let tree = Doc::new();
        {
            let defs = tree.get_or_insert_map(DEFS);
            let mut txn = tree.transact_mut();
            let live = defs.insert(&mut txn, "tag-own", MapPrelim::default());
            live.insert(&mut txn, "name", "Projekt");
            live.insert(&mut txn, "color", "blue");
            // A deleted tag holds the id a new "Alt" would get: the new one gets another.
            let gone = defs.insert(&mut txn, derived_id("Alt").as_str(), MapPrelim::default());
            gone.insert(&mut txn, "name", "Alt");
            gone.insert(&mut txn, "deletedAt", 1.0);
        }
        let names = vec!["projekt".to_owned(), " Alt ".to_owned(), String::new()];
        let update = tag_pages_update(&tree, &[("p1", &names)], 1_000).unwrap();
        let copy = Doc::new();
        copy.transact_mut()
            .apply_update(Update::decode_v1(&update).unwrap())
            .unwrap();
        let txn = tree.transact();
        let assigned = txn.get_map(ASSIGNED).unwrap();
        let keys: Vec<String> = assigned.keys(&txn).map(str::to_owned).collect();
        assert_eq!(keys.len(), 2);
        assert!(keys.contains(&"p1:tag-own".to_owned()));
        let new = keys
            .iter()
            .find_map(|key| key.strip_prefix("p1:").filter(|id| *id != "tag-own"))
            .unwrap();
        assert_ne!(new, derived_id("Alt"));
        let defs = txn.get_map(DEFS).unwrap();
        let Some(Out::YMap(entry)) = defs.get(&txn, new) else {
            panic!("no new tag")
        };
        assert_eq!(entry.get(&txn, "name").unwrap().to_string(&txn), "Alt");
        assert_eq!(entry.get(&txn, "color").unwrap().to_string(&txn), "gray");
        // The change holds everything: applied elsewhere, it gives the same assignments.
        let copy_txn = copy.transact();
        assert_eq!(copy_txn.get_map(ASSIGNED).unwrap().len(&copy_txn), 2);
    }
}
