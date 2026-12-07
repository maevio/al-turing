//! Backlinks (M14-1, NAV-16): the blocks that link to a page, with their text and the block to jump
//! to; mentions of the title without a link; pages in the trash stay out; the list follows changes.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::crdt_text::{CONTENT_FRAGMENT, LINK_MARK};
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use yrs::types::xml::{Xml, XmlFragment, XmlTextPrelim};
use yrs::updates::decoder::Decode;
use yrs::{Doc, ReadTxn, StateVector, Transact, XmlElementPrelim};

mod common;

use common::{Tree, add_page, open, save_tree};

/// A piece of a block's text: plain text, or a link to a page.
enum Piece<'a> {
    Text(&'a str),
    Link(&'a str),
}

/// A page whose blocks are stored as the editor stores them (block group, block container with its
/// id, paragraph with text and page links).
fn page_with(
    workspace: &Workspace,
    tree: &Tree,
    title: &str,
    blocks: &[(&str, &[Piece])],
) -> String {
    let id = workspace.create_doc(DocKind::Page).unwrap();
    save_tree(workspace, tree.set_title(&id, title));
    workspace
        .save_updates(&id, vec![blocks_state(blocks)])
        .unwrap();
    id
}

fn blocks_state(blocks: &[(&str, &[Piece])]) -> Vec<u8> {
    let doc = Doc::new();
    let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
    {
        let mut txn = doc.transact_mut();
        let group = fragment.push_back(&mut txn, XmlElementPrelim::empty("blockGroup"));
        for (block, pieces) in blocks {
            let container = group.push_back(&mut txn, XmlElementPrelim::empty("blockContainer"));
            container.insert_attribute(&mut txn, "id", *block);
            let paragraph = container.push_back(&mut txn, XmlElementPrelim::empty("paragraph"));
            for piece in *pieces {
                match piece {
                    Piece::Text(text) => {
                        paragraph.push_back(&mut txn, XmlTextPrelim::new(*text));
                    }
                    Piece::Link(target) => {
                        let link =
                            paragraph.push_back(&mut txn, XmlElementPrelim::empty("pageRef"));
                        link.insert_attribute(&mut txn, "pageId", *target);
                    }
                }
            }
        }
    }
    doc.transact()
        .encode_state_as_update_v1(&StateVector::default())
}

fn marked(id: &str) -> String {
    format!("{LINK_MARK}{id}{LINK_MARK}")
}

#[test]
fn lists_the_linking_blocks_with_their_text_and_leaves_out_the_trash() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let garden = add_page(&workspace, &tree, "Garten", "Beete planen");
    let other = add_page(&workspace, &tree, "Werkzeug", "Spaten");
    let plan = page_with(
        &workspace,
        &tree,
        "Plan",
        &[
            (
                "b1",
                &[
                    Piece::Text("Siehe "),
                    Piece::Link(&garden),
                    Piece::Text(" und "),
                    Piece::Link(&other),
                ],
            ),
            ("b2", &[Piece::Text("Ohne Verweis")]),
            (
                "b3",
                &[
                    Piece::Link(&garden),
                    Piece::Text(" noch einmal"),
                    Piece::Link(&garden),
                ],
            ),
        ],
    );
    let child = page_with(
        &workspace,
        &tree,
        "Unterseite",
        &[("c1", &[Piece::Link(&garden)])],
    );
    save_tree(&workspace, tree.set_parent(&child, &plan));
    let trashed = page_with(&workspace, &tree, "Alt", &[("t1", &[Piece::Link(&garden)])]);
    save_tree(&workspace, tree.trash(&trashed));
    // A page linking to itself is no backlink.
    workspace
        .save_updates(
            &garden,
            vec![blocks_state(&[("g1", &[Piece::Link(&garden)])])],
        )
        .unwrap();

    let found = workspace.backlinks(&garden).unwrap();
    let places: Vec<(&str, &str, &str)> = found
        .links
        .iter()
        .map(|link| {
            (
                link.title.as_str(),
                link.block_id.as_str(),
                link.context.as_str(),
            )
        })
        .collect();
    let first = format!("Siehe {} und {}", marked(&garden), marked(&other));
    let twice = format!("{} noch einmal{}", marked(&garden), marked(&garden));
    let below = marked(&garden);
    assert_eq!(
        places,
        vec![
            ("Plan", "b1", first.as_str()),
            ("Plan", "b3", twice.as_str()),
            ("Unterseite", "c1", below.as_str()),
        ]
    );
    assert_eq!(found.links[2].path, vec!["Plan".to_owned()]);
    // The other page sees only the first block.
    let to_other = workspace.backlinks(&other).unwrap();
    assert_eq!(to_other.links.len(), 1);
    assert_eq!(to_other.links[0].block_id, "b1");
    workspace.close().unwrap();
}

#[test]
fn follows_changes_at_once_and_suggests_mentions_without_a_link() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let garden = add_page(&workspace, &tree, "Gartenhaus", "Holz bestellen");
    let linking = page_with(
        &workspace,
        &tree,
        "Plan",
        &[("b1", &[Piece::Link(&garden)])],
    );
    let naming = add_page(
        &workspace,
        &tree,
        "Notizen",
        "Das Gartenhaus braucht ein neues Dach.",
    );
    // Named, but in the trash; and named only as part of a longer word.
    let trashed = add_page(&workspace, &tree, "Alt", "Gartenhaus streichen");
    save_tree(&workspace, tree.trash(&trashed));
    add_page(&workspace, &tree, "Andere", "Gartenhausschlüssel suchen");

    let found = workspace.backlinks(&garden).unwrap();
    assert_eq!(found.links.len(), 1);
    let mentions: Vec<&str> = found.mentions.iter().map(|m| m.page_id.as_str()).collect();
    assert_eq!(
        mentions,
        vec![naming.as_str()],
        "linking pages and the trash stay out"
    );
    let mention = &found.mentions[0];
    assert_eq!(mention.title, "Notizen");
    let (start, end) = mention.excerpt_highlights[0];
    let highlighted: String = mention
        .excerpt
        .chars()
        .skip(start)
        .take(end - start)
        .collect();
    assert_eq!(highlighted, "Gartenhaus");

    // The page's content is deleted, link and all: the next call already knows (pending changes
    // are indexed first).
    let doc = Doc::new();
    {
        let state = workspace.load_state(&linking).unwrap();
        let mut txn = doc.transact_mut();
        txn.apply_update(yrs::Update::decode_v1(&state).unwrap())
            .unwrap();
    }
    let before = doc.transact().state_vector();
    {
        let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
        let mut txn = doc.transact_mut();
        let length = fragment.len(&txn);
        fragment.remove_range(&mut txn, 0, length);
    }
    let removal = doc.transact().encode_state_as_update_v1(&before);
    workspace.save_updates(&linking, vec![removal]).unwrap();
    let found = workspace.backlinks(&garden).unwrap();
    assert!(
        found.links.iter().all(|link| link.page_id != linking),
        "removed link is gone: {:?}",
        found.links
    );
    workspace.close().unwrap();
}

#[test]
fn a_short_title_has_no_mentions() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let short = add_page(&workspace, &tree, "AB", "x");
    add_page(&workspace, &tree, "Text", "AB und AB");
    assert!(workspace.backlinks(&short).unwrap().mentions.is_empty());
    workspace.close().unwrap();
}
