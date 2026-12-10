//! Page content as HTML (IO-13, D-147): what the editor shows, readable in any browser without the
//! app. Lists are grouped as in the editor, toggles open and close without a script, tables keep
//! their header and merged cells. Every text is escaped, and links lead only to web and mail
//! addresses, phone numbers and files of the export, so an exported page runs nothing.

use std::collections::BTreeMap;

use serde_json::Value;

use super::content::{Node, Run};
use super::markdown::Links;

type Attributes = BTreeMap<String, Value>;

const ATTACHMENT_SCHEME: &str = "attachment:";

/// Colour names of the editor; anything else gets no colour.
const COLORS: [&str; 9] = [
    "gray", "brown", "red", "orange", "yellow", "green", "blue", "purple", "pink",
];

/// The blocks of a page as HTML.
pub fn content(nodes: &[Node], links: &dyn Links) -> String {
    let mut out = String::new();
    blocks(nodes, links, &mut out);
    out
}

/// Text for HTML, also inside attribute values in double quotes.
pub(super) fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            c => out.push(c),
        }
    }
    out
}

/// A path within the export as a link: `%`, `#`, `?` and spaces encoded, so that a file name with
/// them still points to its file.
pub(super) fn path_link(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for c in path.chars() {
        match c {
            '%' => out.push_str("%25"),
            '#' => out.push_str("%23"),
            '?' => out.push_str("%3F"),
            ' ' => out.push_str("%20"),
            c if c.is_control() => {}
            c => out.push(c),
        }
    }
    escape(&out)
}

/// A link someone wrote, if the export may keep it: web and mail addresses, phone numbers and
/// relative addresses. `None` for everything a browser would run or open as a document of its own
/// (`javascript:`, `data:`, `file:` …) and for addresses from the root (`/…`, `//server/…`).
pub(super) fn safe_link(url: &str) -> Option<String> {
    // Browsers drop tabs and line breaks anywhere in an address, and controls and spaces at its
    // ends: `java\nscript:` is `javascript:` to them.
    let joined: String = url
        .chars()
        .filter(|c| !matches!(c, '\t' | '\n' | '\r'))
        .collect();
    let cleaned = joined.trim_matches(|c: char| c.is_ascii_control() || c == ' ');
    // Opened from a disk, `//server/x.png` and `\\server\x.png` are files on another computer, which a
    // browser on Windows fetches over the network unasked for a picture; `/x` is a file of this
    // one. Neither belongs to the export.
    if cleaned.is_empty() || cleaned.starts_with(['/', '\\']) {
        return None;
    }
    let scheme_end = cleaned.find([':', '/', '?', '#']);
    if let Some(at) = scheme_end.filter(|&at| cleaned[at..].starts_with(':')) {
        let scheme = cleaned[..at].to_ascii_lowercase();
        if !matches!(scheme.as_str(), "http" | "https" | "mailto" | "tel") {
            return None;
        }
    }
    Some(escape(cleaned))
}

/// Where a picture comes from: an attachment of the export, a web address or picture data. Pictures
/// cannot run anything, so `data:image/…` may stay.
fn picture_source(url: &str, links: &dyn Links) -> Option<String> {
    if let Some(hash) = url.strip_prefix(ATTACHMENT_SCHEME) {
        return links.attachment(hash).map(|path| path_link(&path));
    }
    if url
        .trim_start()
        .to_ascii_lowercase()
        .starts_with("data:image/")
    {
        return Some(escape(url.trim()));
    }
    let link = safe_link(url)?;
    let lower = link.to_ascii_lowercase();
    (!lower.starts_with("mailto:") && !lower.starts_with("tel:")).then_some(link)
}

/// Which list a block belongs to; `None` for blocks outside lists.
#[derive(Clone, Copy, PartialEq, Eq)]
enum List {
    Bullets,
    Numbers,
    Checks,
}

impl List {
    fn of(kind: &str) -> Option<Self> {
        match kind {
            "bulletListItem" => Some(Self::Bullets),
            "numberedListItem" => Some(Self::Numbers),
            "checkListItem" => Some(Self::Checks),
            _ => None,
        }
    }

    fn open(self, attributes: &Attributes, out: &mut String) {
        match self {
            Self::Bullets => out.push_str("<ul>\n"),
            Self::Checks => out.push_str("<ul class=\"checks\">\n"),
            Self::Numbers => match attributes.get("start").and_then(Value::as_u64) {
                Some(start) if start != 1 => out.push_str(&format!("<ol start=\"{start}\">\n")),
                _ => out.push_str("<ol>\n"),
            },
        }
    }

    fn close(self, out: &mut String) {
        out.push_str(match self {
            Self::Numbers => "</ol>\n",
            Self::Bullets | Self::Checks => "</ul>\n",
        });
    }
}

/// Block groups and block containers at any depth; neighbouring list items form one list.
fn blocks(nodes: &[Node], links: &dyn Links, out: &mut String) {
    let mut list: Option<List> = None;
    for node in nodes {
        let Node::Element {
            element,
            attributes,
            children,
        } = node
        else {
            continue;
        };
        if element == "blockGroup" {
            if let Some(open) = list.take() {
                open.close(out);
            }
            blocks(children, links, out);
            continue;
        }
        if element != "blockContainer" {
            continue;
        }
        let (content, nested) = split_container(children);
        let Some(Node::Element {
            element: kind,
            attributes: props,
            children: inline,
        }) = content
        else {
            continue;
        };
        let wanted = List::of(kind);
        if wanted != list {
            if let Some(open) = list {
                open.close(out);
            }
            if let Some(next) = wanted {
                next.open(props, out);
            }
            list = wanted;
        }
        let tags = attributes
            .get("id")
            .and_then(Value::as_str)
            .map(|id| links.markers(id))
            .unwrap_or_default();
        let block = Block {
            kind,
            props,
            inline,
            nested: &nested,
            tags: &tags,
        };
        block.write(links, out);
    }
    if let Some(open) = list {
        open.close(out);
    }
}

fn split_container(children: &[Node]) -> (Option<&Node>, Vec<&Node>) {
    let mut content = None;
    let mut nested = Vec::new();
    for child in children {
        match child {
            Node::Element { element, .. } if element == "blockGroup" => nested.push(child),
            Node::Element { .. } if content.is_none() => content = Some(child),
            _ => {}
        }
    }
    (content, nested)
}

/// One block: its type, its settings, its text and the blocks below it.
struct Block<'a> {
    kind: &'a str,
    props: &'a Attributes,
    inline: &'a [Node],
    nested: &'a [&'a Node],
    /// The block's markers as tags (` #wichtig #aufgabe/erledigt`).
    tags: &'a str,
}

impl Block<'_> {
    fn write(&self, links: &dyn Links, out: &mut String) {
        let look = look(self.props);
        match self.kind {
            "paragraph" => {
                let text = self.text(links);
                if !text.is_empty() {
                    out.push_str(&format!("<p{look}>{text}</p>\n"));
                }
                self.below(links, out);
            }
            "heading" => self.heading(&look, links, out),
            "bulletListItem" | "numberedListItem" => {
                out.push_str(&format!("<li{look}>{}", self.text(links)));
                self.inside(links, out);
                out.push_str("</li>\n");
            }
            "checkListItem" => {
                let checked = matches!(self.props.get("checked"), Some(Value::Bool(true)))
                    || matches!(self.props.get("checked"), Some(Value::String(value)) if value == "true");
                let (class, mark) = if checked {
                    (" class=\"done\"", " checked")
                } else {
                    ("", "")
                };
                out.push_str(&format!(
                    "<li{class}><input type=\"checkbox\" disabled{mark}> <span{look}>{}</span>",
                    self.text(links)
                ));
                self.inside(links, out);
                out.push_str("</li>\n");
            }
            "toggleListItem" => {
                out.push_str(&format!(
                    "<details class=\"toggle\"><summary{look}>{}</summary>\n",
                    self.text(links)
                ));
                self.inside(links, out);
                out.push_str("</details>\n");
            }
            "quote" => {
                out.push_str(&format!(
                    "<blockquote{look}>{}</blockquote>\n",
                    self.text(links)
                ));
                self.below(links, out);
            }
            "callout" => {
                let kind = self
                    .props
                    .get("kind")
                    .and_then(Value::as_str)
                    .filter(|kind| matches!(*kind, "tip" | "important" | "warning" | "caution"))
                    .unwrap_or("note");
                out.push_str(&format!(
                    "<aside class=\"callout callout-{kind}\"><p>{}</p>\n",
                    self.text(links)
                ));
                self.inside(links, out);
                out.push_str("</aside>\n");
            }
            "codeBlock" => {
                let language = text_attribute(self.props, "language");
                let class = if language.is_empty() || language == "text" {
                    String::new()
                } else {
                    format!(" class=\"language-{}\"", escape(language))
                };
                out.push_str(&format!(
                    "<pre><code{class}>{}</code></pre>\n",
                    escape(&plain_text(self.inline))
                ));
                self.below(links, out);
            }
            // The LaTeX source: drawing it would need a script or a TeX renderer (D-147).
            "math" => {
                let source = text_attribute(self.props, "source").trim();
                if !source.is_empty() {
                    out.push_str(&format!(
                        "<pre class=\"math\"><code>{}</code></pre>\n",
                        escape(source)
                    ));
                }
                self.below(links, out);
            }
            "table" => {
                table(self.props, self.inline, links, out);
                self.below(links, out);
            }
            "divider" => {
                out.push_str("<hr>\n");
                self.below(links, out);
            }
            "image" => {
                image(self.props, &look, links, out);
                self.below(links, out);
            }
            "file" => {
                file(self.props, links, out);
                self.below(links, out);
            }
            // A button that puts a template into the page: nothing to read.
            "contentButton" => self.below(links, out),
            _ => {
                let text = self.text(links);
                if !text.is_empty() {
                    out.push_str(&format!("<p{look}>{text}</p>\n"));
                }
                self.below(links, out);
            }
        }
    }

    /// The block's text with its markers as tags; code, tables and pictures have none.
    fn text(&self, links: &dyn Links) -> String {
        let text = inline_html(self.inline, links);
        if text.is_empty() {
            return text;
        }
        format!("{text}{}", tags(self.tags))
    }

    /// A heading; one that can be folded (`isToggleable`) opens and closes like a toggle.
    fn heading(&self, look: &str, links: &dyn Links, out: &mut String) {
        let level = self
            .props
            .get("level")
            .and_then(Value::as_u64)
            .unwrap_or(1)
            .clamp(1, 6);
        let text = self.text(links);
        let toggles = matches!(self.props.get("isToggleable"), Some(Value::Bool(true)));
        if toggles {
            out.push_str(&format!(
                "<details class=\"toggle\"><summary><h{level}{look}>{text}</h{level}></summary>\n"
            ));
            self.inside(links, out);
            out.push_str("</details>\n");
            return;
        }
        if !text.is_empty() {
            out.push_str(&format!("<h{level}{look}>{text}</h{level}>\n"));
        }
        self.below(links, out);
    }

    /// Blocks below one that holds them (list items, toggles, callouts).
    fn inside(&self, links: &dyn Links, out: &mut String) {
        if self.nested.is_empty() {
            return;
        }
        out.push('\n');
        for group in self.nested {
            blocks(std::slice::from_ref(*group), links, out);
        }
    }

    /// Blocks below one that holds no others: indented after it, as in the editor.
    fn below(&self, links: &dyn Links, out: &mut String) {
        if self.nested.is_empty() {
            return;
        }
        out.push_str("<div class=\"children\">\n");
        for group in self.nested {
            blocks(std::slice::from_ref(*group), links, out);
        }
        out.push_str("</div>\n");
    }
}

fn text_attribute<'a>(attributes: &'a Attributes, key: &str) -> &'a str {
    attributes.get(key).and_then(Value::as_str).unwrap_or("")
}

/// A colour name of the editor, if it is one; also `{"stringValue": "red"}` as text marks store it.
fn color_of(value: Option<&Value>) -> Option<&'static str> {
    let name = match value? {
        Value::String(name) => name.as_str(),
        Value::Object(object) => object.get("stringValue")?.as_str()?,
        _ => return None,
    };
    COLORS.iter().copied().find(|known| *known == name)
}

/// Colours and alignment of a block as attributes (` class="c-red" style="text-align: center"`).
fn look(props: &Attributes) -> String {
    let mut classes = Vec::new();
    if let Some(color) = color_of(props.get("textColor")) {
        classes.push(format!("c-{color}"));
    }
    if let Some(color) = color_of(props.get("backgroundColor")) {
        classes.push(format!("bg-{color}"));
    }
    let mut out = String::new();
    if !classes.is_empty() {
        out.push_str(&format!(" class=\"{}\"", classes.join(" ")));
    }
    if let Some(align @ ("center" | "right" | "justify")) =
        props.get("textAlignment").and_then(Value::as_str)
    {
        out.push_str(&format!(" style=\"text-align: {align}\""));
    }
    out
}

/// Markers as tags after a block's text.
fn tags(tags: &str) -> String {
    tags.split_whitespace()
        .map(|tag| format!(" <span class=\"tag\">{}</span>", escape(tag)))
        .collect()
}

/// A table: header cells and merged cells as the editor keeps them.
fn table(props: &Attributes, rows: &[Node], links: &dyn Links, out: &mut String) {
    let header_rows = props.get("headerRows").and_then(Value::as_u64).unwrap_or(0);
    let header_cols = props.get("headerCols").and_then(Value::as_u64).unwrap_or(0);
    let mut body = String::new();
    let mut row_index = 0u64;
    for row in rows {
        let Node::Element {
            element, children, ..
        } = row
        else {
            continue;
        };
        if element != "tableRow" {
            continue;
        }
        body.push_str("<tr>");
        for (col_index, cell) in children.iter().enumerate() {
            let Node::Element {
                element: cell_kind,
                attributes,
                children: paragraphs,
            } = cell
            else {
                continue;
            };
            let header = cell_kind == "tableHeader"
                || row_index < header_rows
                || (col_index as u64) < header_cols;
            let tag = if header { "th" } else { "td" };
            let mut spans = String::new();
            for key in ["colspan", "rowspan"] {
                if let Some(span) = attributes
                    .get(key)
                    .and_then(Value::as_u64)
                    .filter(|n| *n > 1)
                {
                    spans.push_str(&format!(" {key}=\"{span}\""));
                }
            }
            let text: Vec<String> = paragraphs
                .iter()
                .map(|paragraph| match paragraph {
                    Node::Element { children, .. } => inline_html(children, links),
                    Node::Text { .. } => String::new(),
                })
                .collect();
            body.push_str(&format!(
                "<{tag}{spans}{}>{}</{tag}>",
                look(attributes),
                text.join("<br>")
            ));
        }
        body.push_str("</tr>\n");
        row_index += 1;
    }
    if !body.is_empty() {
        out.push_str(&format!(
            "<div class=\"table\"><table>\n<tbody>\n{body}</tbody>\n</table></div>\n"
        ));
    }
}

/// A picture with its caption, shown in the page.
fn image(props: &Attributes, look: &str, links: &dyn Links, out: &mut String) {
    let Some(source) = picture_source(text_attribute(props, "url"), links) else {
        return;
    };
    let caption = text_attribute(props, "caption");
    let alt = if caption.is_empty() {
        text_attribute(props, "name")
    } else {
        caption
    };
    let width = props
        .get("previewWidth")
        .and_then(Value::as_f64)
        .filter(|width| width.is_finite() && *width >= 1.0)
        .map(|width| format!(" width=\"{}\"", width.round() as u64))
        .unwrap_or_default();
    out.push_str(&format!(
        "<figure{look}><img src=\"{source}\" alt=\"{}\"{width} loading=\"lazy\">",
        escape(alt)
    ));
    if !caption.is_empty() {
        out.push_str(&format!("<figcaption>{}</figcaption>", escape(caption)));
    }
    out.push_str("</figure>\n");
}

/// A file (MED-02) as a link to its copy in the export, its caption below.
fn file(props: &Attributes, links: &dyn Links, out: &mut String) {
    let url = text_attribute(props, "url");
    if url.is_empty() {
        return;
    }
    let target = match url.strip_prefix(ATTACHMENT_SCHEME) {
        Some(hash) => links.attachment(hash).map(|path| path_link(&path)),
        None => safe_link(url),
    };
    let name = Some(text_attribute(props, "name"))
        .filter(|name| !name.is_empty())
        .unwrap_or(url);
    match target {
        Some(target) => out.push_str(&format!(
            "<p class=\"file\"><a href=\"{target}\">{}</a></p>\n",
            escape(name)
        )),
        None => out.push_str(&format!("<p class=\"file\">{}</p>\n", escape(name))),
    }
    let caption = text_attribute(props, "caption");
    if !caption.is_empty() {
        out.push_str(&format!("<p class=\"caption\">{}</p>\n", escape(caption)));
    }
}

/// Inline content (text runs, page links, formulas, dates) as HTML.
fn inline_html(nodes: &[Node], links: &dyn Links) -> String {
    let mut out = String::new();
    for node in nodes {
        match node {
            Node::Text { text } => text.iter().for_each(|run| out.push_str(&run_html(run))),
            Node::Element {
                element,
                attributes,
                ..
            } if element == "pageRef" => {
                let id = text_attribute(attributes, "pageId");
                let title = escape(&links.title(id).unwrap_or_default());
                match links.page(id) {
                    Some(target) => out.push_str(&format!(
                        "<a class=\"page\" href=\"{}\">{title}</a>",
                        path_link(&target)
                    )),
                    None => out.push_str(&format!("<span class=\"page\">{title}</span>")),
                }
            }
            Node::Element {
                element,
                attributes,
                ..
            } if element == "inlineMath" => {
                let source = text_attribute(attributes, "source").trim();
                if !source.is_empty() {
                    out.push_str(&format!("<code class=\"math\">{}</code>", escape(source)));
                }
            }
            // A date within text (ED-25) as its stored day; a value that is no day stays as it is.
            Node::Element {
                element,
                attributes,
                ..
            } if element == crate::crdt_text::DATE_INLINE => {
                let day = text_attribute(attributes, crate::crdt_text::DATE_DAY);
                if crate::crdt_text::stored_day(day).is_some() {
                    out.push_str(&format!("<time datetime=\"{day}\">{day}</time>"));
                } else {
                    out.push_str(&escape(day));
                }
            }
            Node::Element { children, .. } => out.push_str(&inline_html(children, links)),
        }
    }
    out
}

/// Text without any formatting (code blocks).
fn plain_text(nodes: &[Node]) -> String {
    let mut out = String::new();
    for node in nodes {
        match node {
            Node::Text { text } => text.iter().for_each(|run| out.push_str(&run.insert)),
            Node::Element { children, .. } => out.push_str(&plain_text(children)),
        }
    }
    out
}

fn has(run: &Run, mark: &str) -> bool {
    run.attributes.contains_key(mark)
}

/// One text run with its formatting; a line break within a block stays one.
fn run_html(run: &Run) -> String {
    let mut body = escape(&run.insert).replace('\n', "<br>");
    if body.is_empty() {
        return body;
    }
    for (mark, tag) in [
        ("code", "code"),
        ("subscript", "sub"),
        ("superscript", "sup"),
        ("strike", "s"),
        ("underline", "u"),
        ("italic", "em"),
        ("bold", "strong"),
    ] {
        if has(run, mark) {
            body = format!("<{tag}>{body}</{tag}>");
        }
    }
    if let Some(color) = color_of(run.attributes.get("textColor")) {
        body = format!("<span class=\"c-{color}\">{body}</span>");
    }
    if let Some(color) = color_of(run.attributes.get("backgroundColor")) {
        body = format!("<span class=\"bg-{color}\">{body}</span>");
    }
    let href = run
        .attributes
        .get("link")
        .and_then(|link| link.get("href"))
        .and_then(Value::as_str);
    if let Some(target) = href.and_then(safe_link) {
        body = format!("<a href=\"{target}\">{body}</a>");
    }
    body
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    struct Fixed;

    impl Links for Fixed {
        fn page(&self, page_id: &str) -> Option<String> {
            (page_id == "p-in").then(|| "Ordner/Mein Plan #1.html".to_owned())
        }
        fn title(&self, page_id: &str) -> Option<String> {
            match page_id {
                "p-in" => Some("Mein <Plan>".to_owned()),
                "p-out" => Some("Woanders".to_owned()),
                _ => None,
            }
        }
        fn attachment(&self, hash: &str) -> Option<String> {
            (hash == "h1").then(|| "../Anhänge/Foto 1.png".to_owned())
        }
        fn markers(&self, block_id: &str) -> String {
            if block_id == "b-marked" {
                " #wichtig #aufgabe/erledigt".to_owned()
            } else {
                String::new()
            }
        }
    }

    fn element(name: &str, attributes: Value, children: Vec<Node>) -> Node {
        Node::Element {
            element: name.into(),
            attributes: attributes
                .as_object()
                .map(|object| object.clone().into_iter().collect())
                .unwrap_or_default(),
            children,
        }
    }

    fn text(runs: &[(&str, Value)]) -> Node {
        Node::Text {
            text: runs
                .iter()
                .map(|(insert, marks)| Run {
                    insert: (*insert).into(),
                    attributes: marks
                        .as_object()
                        .map(|object| object.clone().into_iter().collect())
                        .unwrap_or_default(),
                })
                .collect(),
        }
    }

    fn plain(value: &str) -> Vec<Node> {
        vec![text(&[(value, json!({}))])]
    }

    fn block(
        id: &str,
        kind: &str,
        attributes: Value,
        inline: Vec<Node>,
        nested: Vec<Node>,
    ) -> Node {
        let mut children = vec![element(kind, attributes, inline)];
        if !nested.is_empty() {
            children.push(element("blockGroup", json!({}), nested));
        }
        element("blockContainer", json!({ "id": id }), children)
    }

    fn render(blocks: Vec<Node>) -> String {
        content(&[element("blockGroup", json!({}), blocks)], &Fixed)
    }

    #[test]
    fn text_is_escaped_everywhere() {
        assert_eq!(
            escape("<b> & \"x\" 'y'"),
            "&lt;b&gt; &amp; &quot;x&quot; &#39;y&#39;"
        );
        let html = render(vec![block(
            "b",
            "paragraph",
            json!({}),
            plain("<script>alert(1)</script>"),
            vec![],
        )]);
        assert_eq!(html, "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>\n");
    }

    #[test]
    fn only_harmless_links_are_kept() {
        assert_eq!(
            safe_link("https://example.org/?a=1&b=2"),
            Some("https://example.org/?a=1&amp;b=2".into())
        );
        assert_eq!(
            safe_link("mailto:a@example.org"),
            Some("mailto:a@example.org".into())
        );
        assert_eq!(safe_link("tel:+49 30 1234"), Some("tel:+49 30 1234".into()));
        assert_eq!(
            safe_link("notizen/plan.html"),
            Some("notizen/plan.html".into())
        );
        assert_eq!(safe_link("#oben"), Some("#oben".into()));
        assert_eq!(safe_link("javascript:alert(1)"), None);
        assert_eq!(safe_link(" JaVaScRiPt:alert(1)"), None);
        assert_eq!(safe_link("java\nscript:alert(1)"), None);
        assert_eq!(safe_link("\u{1}javascript:alert(1)"), None);
        assert_eq!(safe_link("data:text/html,<b>x</b>"), None);
        assert_eq!(safe_link("file:///etc/passwd"), None);
        assert_eq!(safe_link("C:\\Users\\x"), None);
        assert_eq!(safe_link("  "), None);
        assert_eq!(safe_link("//example.org/x.png"), None);
        assert_eq!(safe_link(" \\\\server\\share\\x.png"), None);
        assert_eq!(safe_link("/\\server/x.png"), None);
        assert_eq!(safe_link("/etc/passwd"), None);
        let html = render(vec![block(
            "b",
            "paragraph",
            json!({}),
            vec![text(&[
                ("gut", json!({ "link": { "href": "https://example.org" } })),
                (" ", json!({})),
                ("böse", json!({ "link": { "href": "javascript:alert(1)" } })),
            ])],
            vec![],
        )]);
        assert_eq!(
            html,
            "<p><a href=\"https://example.org\">gut</a> böse</p>\n"
        );
    }

    #[test]
    fn paths_of_the_export_stay_links_to_their_files() {
        assert_eq!(
            path_link("../A & B/50% #1 ?.html"),
            "../A%20&amp;%20B/50%25%20%231%20%3F.html"
        );
    }

    #[test]
    fn neighbouring_list_items_form_one_list() {
        let html = render(vec![
            block(
                "1",
                "numberedListItem",
                json!({ "start": 3 }),
                plain("drei"),
                vec![],
            ),
            block(
                "2",
                "numberedListItem",
                json!({}),
                plain("vier"),
                vec![block(
                    "3",
                    "bulletListItem",
                    json!({}),
                    plain("darunter"),
                    vec![],
                )],
            ),
            block("4", "bulletListItem", json!({}), plain("Punkt"), vec![]),
            block(
                "5",
                "checkListItem",
                json!({ "checked": true }),
                plain("fertig"),
                vec![],
            ),
            block(
                "6",
                "checkListItem",
                json!({ "checked": "false" }),
                plain("offen"),
                vec![],
            ),
            block("7", "paragraph", json!({}), plain("danach"), vec![]),
        ]);
        assert_eq!(
            html,
            "<ol start=\"3\">\n<li>drei</li>\n<li>vier\n<ul>\n<li>darunter</li>\n</ul>\n</li>\n</ol>\n\
             <ul>\n<li>Punkt</li>\n</ul>\n\
             <ul class=\"checks\">\n\
             <li class=\"done\"><input type=\"checkbox\" disabled checked> <span>fertig</span></li>\n\
             <li><input type=\"checkbox\" disabled> <span>offen</span></li>\n</ul>\n\
             <p>danach</p>\n"
        );
    }

    #[test]
    fn toggles_open_and_close_without_a_script() {
        let html = render(vec![
            block(
                "1",
                "toggleListItem",
                json!({}),
                plain("Aufklappen"),
                vec![block(
                    "2",
                    "paragraph",
                    json!({}),
                    plain("versteckt"),
                    vec![],
                )],
            ),
            block(
                "3",
                "heading",
                json!({ "level": 2, "isToggleable": true }),
                plain("Kapitel"),
                vec![block("4", "paragraph", json!({}), plain("Inhalt"), vec![])],
            ),
            block(
                "5",
                "heading",
                json!({ "level": 3 }),
                plain("Fest"),
                vec![block(
                    "6",
                    "paragraph",
                    json!({}),
                    plain("eingerückt"),
                    vec![],
                )],
            ),
        ]);
        assert_eq!(
            html,
            "<details class=\"toggle\"><summary>Aufklappen</summary>\n\n<p>versteckt</p>\n</details>\n\
             <details class=\"toggle\"><summary><h2>Kapitel</h2></summary>\n\n<p>Inhalt</p>\n</details>\n\
             <h3>Fest</h3>\n<div class=\"children\">\n<p>eingerückt</p>\n</div>\n"
        );
    }

    #[test]
    fn formatting_colours_and_alignment() {
        let html = render(vec![block(
            "b",
            "paragraph",
            json!({ "textAlignment": "center", "textColor": "blue", "backgroundColor": "default" }),
            vec![text(&[
                ("fett", json!({ "bold": {}, "italic": {} })),
                (" x", json!({})),
                ("2", json!({ "superscript": {} })),
                (" rot", json!({ "textColor": { "stringValue": "red" } })),
                (" böse", json!({ "textColor": { "stringValue": "red;x" } })),
                ("\nneue Zeile", json!({ "code": {} })),
            ])],
            vec![],
        )]);
        assert_eq!(
            html,
            "<p class=\"c-blue\" style=\"text-align: center\"><strong><em>fett</em></strong> x<sup>2</sup>\
             <span class=\"c-red\"> rot</span> böse<code><br>neue Zeile</code></p>\n"
        );
    }

    #[test]
    fn page_links_dates_formulas_and_markers() {
        let html = render(vec![block(
            "b-marked",
            "paragraph",
            json!({}),
            vec![
                text(&[("Siehe ", json!({}))]),
                element("pageRef", json!({ "pageId": "p-in" }), vec![]),
                text(&[(", ", json!({}))]),
                element("pageRef", json!({ "pageId": "p-out" }), vec![]),
                text(&[(" am ", json!({}))]),
                element("date", json!({ "day": "2027-12-24" }), vec![]),
                text(&[(" mit ", json!({}))]),
                element("inlineMath", json!({ "source": "a<b" }), vec![]),
            ],
            vec![],
        )]);
        assert_eq!(
            html,
            "<p>Siehe <a class=\"page\" href=\"Ordner/Mein%20Plan%20%231.html\">Mein &lt;Plan&gt;</a>, \
             <span class=\"page\">Woanders</span> am <time datetime=\"2027-12-24\">2027-12-24</time> mit \
             <code class=\"math\">a&lt;b</code> <span class=\"tag\">#wichtig</span> \
             <span class=\"tag\">#aufgabe/erledigt</span></p>\n"
        );
    }

    #[test]
    fn code_math_callouts_and_quotes() {
        let html = render(vec![
            block(
                "1",
                "codeBlock",
                json!({ "language": "rust\" onclick=\"x" }),
                plain("if a < b {\n}"),
                vec![],
            ),
            block(
                "2",
                "math",
                json!({ "source": " \\frac{1}{2} " }),
                vec![],
                vec![],
            ),
            block(
                "3",
                "callout",
                json!({ "kind": "warning" }),
                plain("Achtung"),
                vec![block("4", "paragraph", json!({}), plain("innen"), vec![])],
            ),
            block(
                "5",
                "callout",
                json!({ "kind": "x" }),
                plain("Notiz"),
                vec![],
            ),
            block("6", "quote", json!({}), plain("Zitat"), vec![]),
            block("7", "divider", json!({}), vec![], vec![]),
            block(
                "8",
                "contentButton",
                json!({ "label": "Vorlage" }),
                vec![],
                vec![],
            ),
        ]);
        assert_eq!(
            html,
            "<pre><code class=\"language-rust&quot; onclick=&quot;x\">if a &lt; b {\n}</code></pre>\n\
             <pre class=\"math\"><code>\\frac{1}{2}</code></pre>\n\
             <aside class=\"callout callout-warning\"><p>Achtung</p>\n\n<p>innen</p>\n</aside>\n\
             <aside class=\"callout callout-note\"><p>Notiz</p>\n</aside>\n\
             <blockquote>Zitat</blockquote>\n<hr>\n"
        );
    }

    #[test]
    fn tables_keep_header_and_merged_cells() {
        let cell = |kind: &str, attributes: Value, value: &str| {
            element(
                kind,
                attributes,
                vec![element("tableParagraph", json!({}), plain(value))],
            )
        };
        let html = render(vec![block(
            "t",
            "table",
            json!({ "headerRows": 1 }),
            vec![
                element(
                    "tableRow",
                    json!({}),
                    vec![
                        cell("tableCell", json!({ "colspan": 2 }), "Kopf"),
                        cell("tableHeader", json!({}), "Rand"),
                    ],
                ),
                element(
                    "tableRow",
                    json!({}),
                    vec![
                        cell("tableCell", json!({ "rowspan": 1 }), "a|b"),
                        cell("tableCell", json!({ "backgroundColor": "yellow" }), "<c>"),
                    ],
                ),
            ],
            vec![],
        )]);
        assert_eq!(
            html,
            "<div class=\"table\"><table>\n<tbody>\n\
             <tr><th colspan=\"2\">Kopf</th><th>Rand</th></tr>\n\
             <tr><td>a|b</td><td class=\"bg-yellow\">&lt;c&gt;</td></tr>\n\
             </tbody>\n</table></div>\n"
        );
    }

    #[test]
    fn pictures_and_files_point_into_the_export() {
        let html = render(vec![
            block(
                "1",
                "image",
                json!({ "url": "attachment:h1", "name": "Foto.png", "caption": "Unser \"Garten\"", "previewWidth": 320.4 }),
                vec![],
                vec![],
            ),
            block(
                "2",
                "image",
                json!({ "url": "javascript:alert(1)" }),
                vec![],
                vec![],
            ),
            block(
                "3",
                "image",
                json!({ "url": "https://example.org/a.png" }),
                vec![],
                vec![],
            ),
            block(
                "4",
                "file",
                json!({ "url": "attachment:h1", "name": "Rechnung.pdf", "caption": "März" }),
                vec![],
                vec![],
            ),
            block(
                "5",
                "file",
                json!({ "url": "attachment:fehlt", "name": "Weg.pdf" }),
                vec![],
                vec![],
            ),
        ]);
        assert_eq!(
            html,
            "<figure><img src=\"../Anh\u{e4}nge/Foto%201.png\" alt=\"Unser &quot;Garten&quot;\" width=\"320\" \
             loading=\"lazy\"><figcaption>Unser &quot;Garten&quot;</figcaption></figure>\n\
             <figure><img src=\"https://example.org/a.png\" alt=\"\" loading=\"lazy\"></figure>\n\
             <p class=\"file\"><a href=\"../Anh\u{e4}nge/Foto%201.png\">Rechnung.pdf</a></p>\n\
             <p class=\"caption\">März</p>\n\
             <p class=\"file\">Weg.pdf</p>\n"
        );
    }

    #[test]
    fn empty_blocks_leave_nothing_but_their_children() {
        let html = render(vec![block(
            "1",
            "paragraph",
            json!({}),
            vec![],
            vec![block("2", "paragraph", json!({}), plain("Kind"), vec![])],
        )]);
        assert_eq!(html, "<div class=\"children\">\n<p>Kind</p>\n</div>\n");
    }
}
