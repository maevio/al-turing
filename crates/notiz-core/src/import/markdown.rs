//! Markdown text as the blocks of a page. Tolerant: Markdown has no errors, and what it holds beyond
//! what a page can hold comes out as its text and a finding in the report.

use std::collections::BTreeMap;

use pulldown_cmark::{
    BlockQuoteKind, CodeBlockKind, Event, HeadingLevel, Options, Parser, Tag, TagEnd,
};
use serde_json::{Map, Value};

use crate::export::{Node, Run};
use crate::update_log;

/// Lists nested deeper than this stay at this depth: the tree is walked recursively later on.
const MAX_DEPTH: usize = 16;

/// What a link in the text can point to, as the archive knows it.
pub enum Target {
    /// A web address or other address that stays as it is.
    Outside,
    Page(String),
    File {
        address: String,
        name: String,
    },
    Missing,
}

/// The archive's part: finding what links point to, and hearing what did not fit.
pub trait Links {
    fn resolve(&mut self, href: &str) -> Target;
    fn finding(&mut self, code: &str, detail: Option<String>);
}

/// A block that holds others while they are read: a list item or a notice box.
struct Item {
    kind: &'static str,
    attributes: BTreeMap<String, Value>,
    checked: Option<bool>,
    head: Option<Vec<Node>>,
    nested: Vec<Node>,
    /// How deep in quotes the item stands: a notice box is read like the page itself, and the
    /// quotes around it count again after it.
    quotes: usize,
}

/// The kind of block a run of text belongs to right now.
struct Builder<'a> {
    links: &'a mut dyn Links,
    /// The blocks of the page, the top one if not inside an item.
    top: Vec<Node>,
    items: Vec<Item>,
    lists: Vec<Option<u64>>,
    inline: Vec<Node>,
    marks: BTreeMap<String, Value>,
    /// Blocks that follow the paragraph being read: pictures and files named in its text.
    after: Vec<Node>,
    quotes: usize,
    heading: Option<u8>,
    code: Option<String>,
    code_text: String,
    image: Option<(String, String)>,
    /// Inside a link that became a link to a page: its text is the page's title.
    skipping: bool,
    link_marked: bool,
    table: Vec<Node>,
    row: Vec<Node>,
    html_noted: bool,
    /// Formulas set off with `$$` in the text being read: one alone in a paragraph is a formula block.
    display: usize,
}

fn element(name: &str, attributes: BTreeMap<String, Value>, children: Vec<Node>) -> Node {
    Node::Element {
        element: name.into(),
        attributes,
        children,
    }
}

fn container(
    kind: &str,
    attributes: BTreeMap<String, Value>,
    inline: Vec<Node>,
    nested: Vec<Node>,
) -> Node {
    let mut children = vec![element(kind, attributes, inline)];
    if !nested.is_empty() {
        children.push(element("blockGroup", BTreeMap::new(), nested));
    }
    element(
        "blockContainer",
        BTreeMap::from([("id".to_owned(), Value::String(update_log::new_id()))]),
        children,
    )
}

/// A picture or a file as a block of its own.
pub fn media_block(kind: &str, address: &str, name: &str) -> Node {
    container(
        kind,
        BTreeMap::from([
            ("url".to_owned(), Value::from(address)),
            ("name".to_owned(), Value::from(name)),
        ]),
        Vec::new(),
        Vec::new(),
    )
}

/// One text as a block, in the form the top-level group of a page holds it.
pub fn group_of(blocks: Vec<Node>) -> Vec<Node> {
    if blocks.is_empty() {
        return Vec::new();
    }
    vec![element("blockGroup", BTreeMap::new(), blocks)]
}

/// Formatting that Markdown writes as HTML elements, as the export does (ED-19).
const HTML_MARKS: [&str; 3] = ["underline", "superscript", "subscript"];

/// The formatting a lone opening or closing tag such as `<sup>` or `</u>` turns on or off.
fn html_mark(html: &str) -> Option<(&'static str, bool)> {
    let tag = html.trim().to_ascii_lowercase();
    let inner = tag.strip_prefix('<')?.strip_suffix('>')?;
    let (name, on) = match inner.strip_prefix('/') {
        Some(name) => (name, false),
        None => (inner, true),
    };
    let mark = match name.trim() {
        "u" | "ins" => "underline",
        "sup" => "superscript",
        "sub" => "subscript",
        _ => return None,
    };
    Some((mark, on))
}

/// Text without its tags: `<aside>` and the like are how exports write what Markdown has no form for.
/// A `<` not followed by what starts a tag is text, as in `a < b`.
fn without_tags(html: &str) -> String {
    let mut text = String::new();
    let mut inside = false;
    let mut chars = html.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '<' if !inside
                && chars.peek().is_some_and(|next| {
                    next.is_ascii_alphabetic() || matches!(next, '/' | '!' | '?')
                }) =>
            {
                inside = true;
            }
            '>' if inside => inside = false,
            c if !inside => text.push(c),
            _ => {}
        }
    }
    for (entity, shown) in [
        ("&lt;", "<"),
        ("&gt;", ">"),
        ("&quot;", "\""),
        ("&#39;", "'"),
        ("&nbsp;", " "),
        ("&amp;", "&"),
    ] {
        text = text.replace(entity, shown);
    }
    text
}

impl Builder<'_> {
    /// The inline content read so far, handed over to the block it belongs to.
    fn take_inline(&mut self) -> Vec<Node> {
        self.display = 0;
        // Formatting from HTML tags ends with its block, like an element HTML leaves open.
        for mark in HTML_MARKS {
            self.marks.remove(mark);
        }
        std::mem::take(&mut self.inline)
    }

    /// A formula within text (`$…$`), or one set off (`$$…$$`), which stands alone as a block.
    fn add_formula(&mut self, source: &str, display: bool) {
        if self.skipping || self.code.is_some() {
            return;
        }
        if let Some((_, alt)) = &mut self.image {
            alt.push_str(source);
            return;
        }
        if display {
            self.display += 1;
        }
        self.inline.push(element(
            "inlineMath",
            BTreeMap::from([("source".to_owned(), Value::from(source.trim()))]),
            Vec::new(),
        ));
    }

    fn add_text(&mut self, text: &str) {
        if text.is_empty() || self.skipping {
            return;
        }
        if let Some((_, alt)) = &mut self.image {
            alt.push_str(text);
            return;
        }
        if self.code.is_some() {
            self.code_text.push_str(text);
            return;
        }
        let attributes = self.marks.clone();
        if let Some(Node::Text { text: runs }) = self.inline.last_mut() {
            if let Some(last) = runs.last_mut().filter(|run| run.attributes == attributes) {
                last.insert.push_str(text);
            } else {
                runs.push(Run {
                    insert: text.to_owned(),
                    attributes,
                });
            }
            return;
        }
        self.inline.push(Node::Text {
            text: vec![Run {
                insert: text.to_owned(),
                attributes,
            }],
        });
    }

    fn mark(&mut self, name: &str, on: bool) {
        if on {
            self.marks
                .insert(name.to_owned(), Value::Object(Map::new()));
        } else {
            self.marks.remove(name);
        }
    }

    /// A finished block goes to the item it stands in, or to the page.
    fn emit(&mut self, block: Node) {
        match self.items.last_mut() {
            Some(item) => item.nested.push(block),
            None => self.top.push(block),
        }
    }

    fn emit_after(&mut self) {
        for block in std::mem::take(&mut self.after) {
            self.emit(block);
        }
    }

    fn end_paragraph(&mut self) {
        // A paragraph that is nothing but a set-off formula is a formula block (ED-16).
        let lone = self.display == 1 && self.inline.len() == 1;
        let inline = self.take_inline();
        if lone && let Some(Node::Element { attributes, .. }) = inline.first() {
            self.emit(container(
                "math",
                attributes.clone(),
                Vec::new(),
                Vec::new(),
            ));
            self.emit_after();
            return;
        }
        // Only a paragraph before anything else is the item's own text; a later one would move up.
        if let Some(item) = self.items.last_mut()
            && item.head.is_none()
            && item.nested.is_empty()
            && self.quotes == 0
        {
            item.head = Some(inline);
        } else if !inline.is_empty() {
            let kind = if self.quotes > 0 {
                "quote"
            } else {
                "paragraph"
            };
            self.emit(container(kind, BTreeMap::new(), inline, Vec::new()));
        }
        self.emit_after();
    }

    fn start_link(&mut self, href: &str) {
        match self.links.resolve(href) {
            Target::Outside => {
                let mut target = Map::new();
                target.insert("href".to_owned(), Value::from(href));
                self.marks.insert("link".to_owned(), Value::Object(target));
                self.link_marked = true;
            }
            Target::Page(id) => {
                self.inline.push(element(
                    "pageRef",
                    BTreeMap::from([("pageId".to_owned(), Value::from(id))]),
                    Vec::new(),
                ));
                self.skipping = true;
            }
            Target::File { address, name } => {
                self.after.push(media_block("file", &address, &name));
            }
            Target::Missing => self.links.finding("brokenLink", Some(href.to_owned())),
        }
    }

    fn end_image(&mut self) {
        let Some((href, alt)) = self.image.take() else {
            return;
        };
        match self.links.resolve(&href) {
            Target::File { address, name } => {
                let kind = if is_picture(&name) { "image" } else { "file" };
                self.after.push(media_block(kind, &address, &name));
            }
            Target::Outside => {
                // Never loaded (BH-CP-18), but not lost either.
                self.after.push(media_block("image", &href, &alt));
            }
            Target::Page(_) | Target::Missing => {
                self.links.finding("missingFile", Some(href));
                self.add_text(&alt);
            }
        }
    }

    fn html(&mut self, html: &str) {
        if let Some((mark, on)) = html_mark(html) {
            self.mark(mark, on);
            return;
        }
        let text = without_tags(html);
        if !self.html_noted {
            self.html_noted = true;
            self.links.finding("html", None);
        }
        self.add_text(text.trim_end_matches('\n'));
    }

    /// Text before a list or a notice box inside an item is that item's own.
    fn end_head(&mut self) {
        if self.items.last().is_some_and(|item| item.head.is_none()) {
            let inline = self.take_inline();
            if let Some(item) = self.items.last_mut() {
                item.head = Some(inline);
            }
        }
    }

    /// A Markdown alert (`> [!WARNING]`) is a notice box (ED-09) of that kind; what it holds after its
    /// first paragraph are the box's sub-blocks.
    fn start_callout(&mut self, kind: BlockQuoteKind) {
        self.end_head();
        let kind = match kind {
            BlockQuoteKind::Note => "note",
            BlockQuoteKind::Tip => "tip",
            BlockQuoteKind::Important => "important",
            BlockQuoteKind::Warning => "warning",
            BlockQuoteKind::Caution => "caution",
        };
        self.items.push(Item {
            kind: "callout",
            attributes: BTreeMap::from([("kind".to_owned(), Value::from(kind))]),
            checked: None,
            head: None,
            nested: Vec::new(),
            quotes: std::mem::take(&mut self.quotes),
        });
    }

    fn end_item(&mut self) {
        let Some(mut item) = self.items.pop() else {
            return;
        };
        let head = item.head.take().unwrap_or_else(|| self.take_inline());
        let mut attributes = std::mem::take(&mut item.attributes);
        if let Some(checked) = item.checked {
            attributes.insert("checked".to_owned(), Value::Bool(checked));
        }
        let kind = if item.checked.is_some() {
            "checkListItem"
        } else {
            item.kind
        };
        if self.items.len() >= MAX_DEPTH {
            self.emit(container(kind, attributes, head, Vec::new()));
            for block in std::mem::take(&mut item.nested) {
                self.emit(block);
            }
        } else {
            self.emit(container(
                kind,
                attributes,
                head,
                std::mem::take(&mut item.nested),
            ));
        }
        self.emit_after();
    }

    fn event(&mut self, event: Event<'_>) {
        match event {
            Event::Start(tag) => self.start(tag),
            Event::End(tag) => self.end(tag),
            Event::Text(text) => self.add_text(&text),
            Event::Code(text) => {
                self.mark("code", true);
                self.add_text(&text);
                self.mark("code", false);
            }
            Event::SoftBreak => self.add_text(" "),
            Event::HardBreak => self.add_text("\n"),
            Event::Html(html) => {
                self.html(&html);
                if html.ends_with('\n') && !self.inline.is_empty() {
                    self.end_paragraph();
                }
            }
            Event::InlineHtml(html) => self.html(&html),
            Event::Rule => self.emit(container(
                "divider",
                BTreeMap::new(),
                Vec::new(),
                Vec::new(),
            )),
            Event::TaskListMarker(checked) => {
                if let Some(item) = self.items.last_mut() {
                    item.checked = Some(checked);
                }
            }
            Event::InlineMath(source) => self.add_formula(&source, false),
            Event::DisplayMath(source) => self.add_formula(&source, true),
            Event::FootnoteReference(text) => self.add_text(&text),
        }
    }

    fn start(&mut self, tag: Tag<'_>) {
        match tag {
            Tag::Heading { level, .. } => {
                self.heading = Some(match level {
                    HeadingLevel::H1 => 1,
                    HeadingLevel::H2 => 2,
                    // A page has three levels (ED-03); deeper ones stay headings at the last.
                    _ => 3,
                });
            }
            Tag::BlockQuote(Some(kind)) => self.start_callout(kind),
            Tag::BlockQuote(None) => self.quotes += 1,
            Tag::CodeBlock(kind) => {
                self.code = Some(match kind {
                    CodeBlockKind::Fenced(language) => language.to_string(),
                    CodeBlockKind::Indented => String::new(),
                });
            }
            Tag::List(first) => {
                self.end_head();
                self.lists.push(first);
            }
            Tag::Item => {
                let ordered = self.lists.last().is_some_and(Option::is_some);
                self.items.push(Item {
                    kind: if ordered {
                        "numberedListItem"
                    } else {
                        "bulletListItem"
                    },
                    attributes: BTreeMap::new(),
                    checked: None,
                    head: None,
                    nested: Vec::new(),
                    quotes: self.quotes,
                });
            }
            Tag::Emphasis => self.mark("italic", true),
            Tag::Strong => self.mark("bold", true),
            Tag::Strikethrough => self.mark("strike", true),
            Tag::Link { dest_url, .. } => self.start_link(&dest_url),
            Tag::Image { dest_url, .. } => self.image = Some((dest_url.to_string(), String::new())),
            _ => {}
        }
    }

    fn end(&mut self, tag: TagEnd) {
        match tag {
            TagEnd::Paragraph => self.end_paragraph(),
            TagEnd::Heading(_) => {
                let level = self.heading.take().unwrap_or(1);
                let inline = self.take_inline();
                let attributes = BTreeMap::from([("level".to_owned(), Value::from(level))]);
                self.emit(container("heading", attributes, inline, Vec::new()));
                self.emit_after();
            }
            TagEnd::BlockQuote(Some(_)) => {
                let outside = self.items.last().map_or(0, |item| item.quotes);
                self.end_item();
                self.quotes = outside;
            }
            TagEnd::BlockQuote(None) => self.quotes = self.quotes.saturating_sub(1),
            TagEnd::CodeBlock => {
                let language = self.code.take().unwrap_or_default();
                let text = std::mem::take(&mut self.code_text);
                // A code block marked `math` is a formula, as several programs write one (ED-16).
                if language == "math" {
                    let source = BTreeMap::from([("source".to_owned(), Value::from(text.trim()))]);
                    self.emit(container("math", source, Vec::new(), Vec::new()));
                    return;
                }
                let inline = vec![Node::Text {
                    text: vec![Run {
                        insert: text.trim_end_matches('\n').to_owned(),
                        attributes: BTreeMap::new(),
                    }],
                }];
                let attributes = BTreeMap::from([("language".to_owned(), Value::from(language))]);
                self.emit(container("codeBlock", attributes, inline, Vec::new()));
            }
            TagEnd::List(_) => {
                self.lists.pop();
            }
            TagEnd::Item => self.end_item(),
            TagEnd::Emphasis => self.mark("italic", false),
            TagEnd::Strong => self.mark("bold", false),
            TagEnd::Strikethrough => self.mark("strike", false),
            TagEnd::Link => {
                if self.link_marked {
                    self.marks.remove("link");
                    self.link_marked = false;
                }
                self.skipping = false;
            }
            TagEnd::Image => self.end_image(),
            TagEnd::TableCell => {
                let inline = self.take_inline();
                let paragraph = element("tableParagraph", BTreeMap::new(), inline);
                self.row
                    .push(element("tableCell", BTreeMap::new(), vec![paragraph]));
            }
            TagEnd::TableHead | TagEnd::TableRow => {
                let cells = std::mem::take(&mut self.row);
                self.table.push(element("tableRow", BTreeMap::new(), cells));
            }
            TagEnd::Table => {
                let rows = std::mem::take(&mut self.table);
                self.emit(container("table", BTreeMap::new(), rows, Vec::new()));
                self.emit_after();
            }
            _ => {}
        }
    }
}

pub fn is_picture(name: &str) -> bool {
    let lower = name.to_lowercase();
    [
        ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".avif", ".svg",
    ]
    .iter()
    .any(|ending| lower.ends_with(ending))
}

/// How Markdown is read; the export checks with it that what it writes reads back the same.
pub(crate) fn options() -> Options {
    // GFM here means the alerts (`> [!NOTE]`), nothing else; formulas are written `$…$` and `$$…$$`.
    Options::ENABLE_TABLES
        | Options::ENABLE_TASKLISTS
        | Options::ENABLE_STRIKETHROUGH
        | Options::ENABLE_GFM
        | Options::ENABLE_MATH
}

/// The blocks of a Markdown text, ready for `add_page`.
pub fn blocks(text: &str, links: &mut dyn Links) -> Vec<Node> {
    let options = options();
    let mut builder = Builder {
        links,
        top: Vec::new(),
        items: Vec::new(),
        lists: Vec::new(),
        inline: Vec::new(),
        marks: BTreeMap::new(),
        after: Vec::new(),
        quotes: 0,
        heading: None,
        code: None,
        code_text: String::new(),
        image: None,
        skipping: false,
        link_marked: false,
        table: Vec::new(),
        row: Vec::new(),
        html_noted: false,
        display: 0,
    };
    for event in Parser::new_ext(text, options) {
        builder.event(event);
    }
    // Text left over: HTML at the very end.
    if !builder.inline.is_empty() {
        builder.end_paragraph();
    }
    group_of(builder.top)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    struct Plain;
    impl Links for Plain {
        fn resolve(&mut self, _: &str) -> Target {
            Target::Outside
        }
        fn finding(&mut self, _: &str, _: Option<String>) {}
    }

    /// The blocks of a Markdown text as lines: type, kind of box, text; sub-blocks indented.
    pub(crate) fn read(text: &str) -> Vec<String> {
        let mut lines = Vec::new();
        outline(&blocks(text, &mut Plain), 0, &mut lines);
        lines
    }

    fn outline(nodes: &[Node], depth: usize, lines: &mut Vec<String>) {
        for node in nodes {
            let Node::Element {
                element, children, ..
            } = node
            else {
                continue;
            };
            if element == "blockGroup" {
                outline(children, depth, lines);
                continue;
            }
            for child in children {
                let Node::Element {
                    element: kind,
                    attributes,
                    children: inner,
                } = child
                else {
                    continue;
                };
                if kind == "blockGroup" {
                    outline(inner, depth + 1, lines);
                    continue;
                }
                let text: String = inner
                    .iter()
                    .map(|node| match node {
                        Node::Text { text } => text.iter().map(|run| run.insert.as_str()).collect(),
                        Node::Element {
                            element,
                            attributes,
                            ..
                        } if element == "inlineMath" => {
                            let source = attributes.get("source").and_then(Value::as_str);
                            format!("${}$", source.unwrap_or_default())
                        }
                        Node::Element { .. } => String::new(),
                    })
                    .collect();
                let of = attributes
                    .get("kind")
                    .or_else(|| attributes.get("source"))
                    .and_then(Value::as_str)
                    .map(|kind| format!("[{kind}]"))
                    .unwrap_or_default();
                lines.push(format!("{}{kind}{of}: {text}", "  ".repeat(depth)));
            }
        }
    }

    fn runs_of(nodes: &[Node], out: &mut Vec<(String, Vec<String>)>) {
        for node in nodes {
            match node {
                Node::Text { text } => out.extend(
                    text.iter()
                        .map(|run| (run.insert.clone(), run.attributes.keys().cloned().collect())),
                ),
                Node::Element { children, .. } => runs_of(children, out),
            }
        }
    }

    #[test]
    fn formatting_tags_become_formatting_and_end_with_their_block() {
        struct Noted(Vec<String>);
        impl Links for Noted {
            fn resolve(&mut self, _: &str) -> Target {
                Target::Outside
            }
            fn finding(&mut self, code: &str, _: Option<String>) {
                self.0.push(code.to_owned());
            }
        }
        let mut noted = Noted(Vec::new());
        let text =
            "mc<sup>**2**</sup>, H<SUB>2</SUB>O und <u>unter</u>\n\nOffen <sup>hoch\n\nDanach";
        let mut runs = Vec::new();
        runs_of(&blocks(text, &mut noted), &mut runs);
        let marked: Vec<(&str, Vec<&str>)> = runs
            .iter()
            .map(|(text, marks)| (text.as_str(), marks.iter().map(String::as_str).collect()))
            .collect();
        assert_eq!(
            marked,
            vec![
                ("mc", vec![]),
                ("2", vec!["bold", "superscript"]),
                (", H", vec![]),
                ("2", vec!["subscript"]),
                ("O und ", vec![]),
                ("unter", vec!["underline"]),
                ("Offen ", vec![]),
                ("hoch", vec!["superscript"]),
                ("Danach", vec![]),
            ]
        );
        assert!(noted.0.is_empty(), "{:?}", noted.0);
        assert_eq!(html_mark(" </Sup> "), Some(("superscript", false)));
        assert_eq!(html_mark("<span>"), None);
    }

    #[test]
    fn dollars_around_a_formula_become_formulas_and_prices_stay_text() {
        assert_eq!(
            read("Fläche $\\pi r^2$ ist rund\n\n$$\n\\sum_{i=1}^n i\n$$\n\nKostet $5 und $10."),
            vec![
                "paragraph: Fläche $\\pi r^2$ ist rund",
                "math[\\sum_{i=1}^n i]: ",
                "paragraph: Kostet $5 und $10.",
            ]
        );
        // A display formula inside running text stays where it is, as a formula within that text.
        assert_eq!(
            read("Vorher $$a+b$$ nachher"),
            vec!["paragraph: Vorher $a+b$ nachher"]
        );
        // Two display formulas in one paragraph are not one block.
        assert_eq!(read("$$a$$ $$b$$"), vec!["paragraph: $a$ $b$"]);
        // A code block marked `math` is a formula too, blank lines and all.
        assert_eq!(
            read("```math\na \\\\\n\nb\n```\n\n```rust\nlet x = 1;\n```"),
            vec!["math[a \\\\\n\nb]: ", "codeBlock: let x = 1;"]
        );
    }

    #[test]
    fn markdown_alerts_become_notice_boxes_with_their_sub_blocks() {
        assert_eq!(
            read("> [!WARNING]\n> Achtung\n>\n> - eins\n> - zwei\n>\n> Noch mehr\n\nDanach"),
            vec![
                "callout[warning]: Achtung",
                "  bulletListItem: eins",
                "  bulletListItem: zwei",
                "  paragraph: Noch mehr",
                "paragraph: Danach",
            ]
        );
        // Blocks before the first paragraph keep their order: the box then has no text of its own.
        assert_eq!(
            read("> [!IMPORTANT]\n> ## Titel\n> Text"),
            vec![
                "callout[important]: ",
                "  heading: Titel",
                "  paragraph: Text"
            ]
        );
    }

    #[test]
    fn alert_markers_are_read_as_other_programs_read_them() {
        // Any case; an unknown kind or text on the marker's line keeps it a quote.
        assert_eq!(read("> [!tip]\n> klein"), vec!["callout[tip]: klein"]);
        assert_eq!(read("> [!FOO]\n> Text"), vec!["quote: [!FOO] Text"]);
        assert_eq!(
            read("> [!NOTE] gleich hier"),
            vec!["quote: [!NOTE] gleich hier"]
        );
    }

    #[test]
    fn a_notice_box_keeps_its_place_in_lists_and_quotes() {
        // In a list item the item's text stays its own, and a quote in the box stays a quote.
        assert_eq!(
            read("- Punkt\n\n  > [!NOTE]\n  > Innen\n  > > zitiert\n"),
            vec![
                "bulletListItem: Punkt",
                "  callout[note]: Innen",
                "    quote: zitiert"
            ]
        );
        // The quote around a box counts again after it.
        assert_eq!(
            read("> außen\n> > [!CAUTION]\n> > tief\n>\n> wieder außen"),
            vec![
                "quote: außen",
                "callout[caution]: tief",
                "quote: wieder außen"
            ]
        );
    }
}
