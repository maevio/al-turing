//! Page content as Markdown (IO-11): readable in any editor, links between pages relative, images
//! as files. Markdown cannot hold everything (colors, underline, blocks nested under paragraphs);
//! the lossless format is the JSON export (docs/EXPORT_FORMAT.md).

use serde_json::Value;

use super::content::{Node, Run};

/// What the renderer needs to know about the rest of the export.
pub trait Links {
    /// Relative link to another exported page, or `None` if it is not part of the export.
    fn page(&self, page_id: &str) -> Option<String>;
    /// Display title of a page (for links to pages outside the export).
    fn title(&self, page_id: &str) -> Option<String>;
    /// Relative link to an attachment file, or `None` if it is not stored.
    fn attachment(&self, hash: &str) -> Option<String>;
    /// The paragraph markers of a block as tags, e.g. ` #wichtig #aufgabe/erledigt` (M14-7), or an
    /// empty text.
    fn markers(&self, _block_id: &str) -> String {
        String::new()
    }
}

const ATTACHMENT_SCHEME: &str = "attachment:";

/// The page as Markdown: its title as heading, then the content. Ends with one newline.
pub fn page(title: &str, content: &[Node], links: &dyn Links) -> String {
    let mut lines = vec![format!("# {}", escape_line_start(&escape(title)))];
    let body = blocks(content, links);
    if !body.is_empty() {
        lines.push(String::new());
        lines.extend(body);
    }
    let mut text = lines.join("\n");
    text.push('\n');
    text
}

/// Lines of a list of nodes: block groups and block containers at any depth.
fn blocks(nodes: &[Node], links: &dyn Links) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut previous: Option<&str> = None;
    let mut number = 0u64;
    for node in nodes {
        let Node::Element {
            element, children, ..
        } = node
        else {
            continue;
        };
        if element == "blockGroup" {
            let inner = blocks(children, links);
            push_block(&mut out, inner, false);
            previous = None;
            continue;
        }
        if element != "blockContainer" {
            continue;
        }
        let tags = match node {
            Node::Element { attributes, .. } => attributes
                .get("id")
                .and_then(Value::as_str)
                .map(|id| links.markers(id))
                .unwrap_or_default(),
            Node::Text { .. } => String::new(),
        };
        let (content, nested): (Option<&Node>, Vec<&Node>) = split_container(children);
        let Some(Node::Element {
            element: kind,
            attributes,
            children: inline,
        }) = content
        else {
            continue;
        };
        number = match (kind.as_str(), previous) {
            ("numberedListItem", Some("numberedListItem")) => number + 1,
            ("numberedListItem", _) => attributes.get("start").and_then(Value::as_u64).unwrap_or(1),
            _ => 0,
        };
        let nested_lines = nested
            .iter()
            .flat_map(|group| blocks(std::slice::from_ref(*group), links))
            .collect::<Vec<_>>();
        let rendered = block(kind, attributes, inline, number, nested_lines, links, &tags);
        let tight = is_list(kind) && previous.is_some_and(|before| same_list(before, kind));
        push_block(&mut out, rendered, tight);
        previous = Some(kind.as_str());
    }
    out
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

/// Appends a block, separated by a blank line unless it continues a list.
fn push_block(out: &mut Vec<String>, lines: Vec<String>, tight: bool) {
    if lines.is_empty() {
        return;
    }
    if !out.is_empty() && !tight {
        out.push(String::new());
    }
    out.extend(lines);
}

fn is_list(kind: &str) -> bool {
    matches!(
        kind,
        "bulletListItem" | "numberedListItem" | "checkListItem" | "toggleListItem"
    )
}

fn same_list(before: &str, kind: &str) -> bool {
    let family = |kind: &str| if kind == "numberedListItem" { 1 } else { 0 };
    is_list(before) && family(before) == family(kind)
}

/// One block with its sub-blocks.
fn block(
    kind: &str,
    attributes: &std::collections::BTreeMap<String, Value>,
    inline: &[Node],
    number: u64,
    nested: Vec<String>,
    links: &dyn Links,
    tags: &str,
) -> Vec<String> {
    // Markers stand at the end of the block's text, where other programs read them as tags; code,
    // tables and pictures get none (they would change what the block says).
    let text = || {
        let text = inline_text(inline, links);
        if text.trim().is_empty() {
            text
        } else {
            format!("{text}{tags}")
        }
    };
    let list = |marker: String, nested: Vec<String>| {
        let indent = " ".repeat(marker.chars().count());
        let mut lines = prefix_lines(&marker, &indent, &text());
        if let Some(first) = nested.first() {
            // A paragraph right below a list item would merge into its text; a list may follow.
            if !starts_list(first) {
                lines.push(String::new());
            }
            lines.extend(nested.into_iter().map(|line| indented(&indent, &line)));
        }
        lines
    };
    let mut lines = match kind {
        "paragraph" => lines_of(&text()),
        "heading" => {
            let level = attributes
                .get("level")
                .and_then(Value::as_u64)
                .unwrap_or(1)
                .clamp(1, 6) as usize;
            let title = text().replace('\n', " ");
            if title.trim().is_empty() {
                Vec::new()
            } else {
                vec![format!("{} {}", "#".repeat(level), title.trim())]
            }
        }
        "bulletListItem" | "toggleListItem" => return list("- ".into(), nested),
        "numberedListItem" => return list(format!("{number}. "), nested),
        "checkListItem" => {
            let checked = matches!(attributes.get("checked"), Some(Value::Bool(true)))
                || matches!(attributes.get("checked"), Some(Value::String(value)) if value == "true");
            return list(if checked { "- [x] " } else { "- [ ] " }.into(), nested);
        }
        "quote" => quoted(lines_of(&text())),
        "callout" => return callout(attributes, &text(), nested),
        "codeBlock" => code_block(attributes, inline),
        "math" => math_block(attributes),
        "table" => table(inline, links),
        "divider" => vec!["---".into()],
        "image" => image(attributes, links),
        "file" => file(attributes, links),
        _ => lines_of(&text()),
    };
    // Markdown cannot nest blocks under a paragraph or heading: they follow it.
    if !nested.is_empty() {
        if lines.is_empty() {
            return nested;
        }
        lines.push(String::new());
        lines.extend(nested);
    }
    lines
}

/// Lines inside a block quote.
fn quoted(lines: Vec<String>) -> Vec<String> {
    lines
        .into_iter()
        .map(|line| {
            if line.is_empty() {
                ">".into()
            } else {
                format!("> {line}")
            }
        })
        .collect()
}

/// A notice box (ED-09) as a Markdown alert, `> [!WARNING]`: its kinds are the kinds of alerts, and its
/// sub-blocks stay inside it.
fn callout(
    attributes: &std::collections::BTreeMap<String, Value>,
    text: &str,
    nested: Vec<String>,
) -> Vec<String> {
    let kind = match attributes.get("kind").and_then(Value::as_str) {
        Some("tip") => "TIP",
        Some("important") => "IMPORTANT",
        Some("warning") => "WARNING",
        Some("caution") => "CAUTION",
        _ => "NOTE",
    };
    let mut inner = lines_of(text);
    if !nested.is_empty() {
        if !inner.is_empty() {
            inner.push(String::new());
        }
        inner.extend(nested);
    }
    let mut lines = vec![format!("> [!{kind}]")];
    lines.extend(quoted(inner));
    lines
}

/// Whether a line opens a list item (`- `, `1. `).
fn starts_list(line: &str) -> bool {
    let digits = line.chars().take_while(char::is_ascii_digit).count();
    line.starts_with("- ") || line == "-" || (digits > 0 && line[digits..].starts_with(". "))
}

fn lines_of(text: &str) -> Vec<String> {
    if text.trim().is_empty() {
        return Vec::new();
    }
    // A line break inside a block: backslash at the end of the line (CommonMark hard break).
    let parts: Vec<&str> = text.split('\n').collect();
    let last = parts.len() - 1;
    parts
        .iter()
        .enumerate()
        .map(|(index, line)| {
            let line = escape_line_start(line);
            if index < last {
                format!("{line}\\")
            } else {
                line
            }
        })
        .collect()
}

/// First line after `marker`, further lines indented to match.
fn prefix_lines(marker: &str, indent: &str, text: &str) -> Vec<String> {
    let lines = lines_of(text);
    if lines.is_empty() {
        return vec![marker.trim_end().to_owned()];
    }
    lines
        .into_iter()
        .enumerate()
        .map(|(index, line)| {
            if index == 0 {
                format!("{marker}{line}")
            } else {
                indented(indent, &line)
            }
        })
        .collect()
}

fn indented(indent: &str, line: &str) -> String {
    if line.is_empty() {
        String::new()
    } else {
        format!("{indent}{line}")
    }
}

fn code_block(
    attributes: &std::collections::BTreeMap<String, Value>,
    inline: &[Node],
) -> Vec<String> {
    let code = plain_text(inline);
    let fence = "`".repeat(longest_run(&code, '`').max(2) + 1);
    let language = attributes
        .get("language")
        .and_then(Value::as_str)
        .map(str::trim)
        // A backtick or a line break would make the line no fence: the code would turn into text,
        // and its closing fence would open a block that swallows the rest of the page.
        .filter(|language| *language != "text" && !language.contains(['`', '\n', '\r']))
        .unwrap_or("");
    let mut lines = vec![format!("{fence}{language}")];
    lines.extend(code.split('\n').map(str::to_owned));
    lines.push(fence);
    lines
}

/// A formula block (ED-16) between `$$` lines, as most programs write one. Where that would not read
/// back as the same formula – a `$$` in the source, a blank line, a line that starts a list or a
/// heading – it goes into a code block marked `math`, which the import reads as a formula again.
fn math_block(attributes: &std::collections::BTreeMap<String, Value>) -> Vec<String> {
    let source = formula_source(attributes);
    if source.is_empty() {
        return Vec::new();
    }
    let (open, close) = if survives_dollars(source) {
        ("$$".to_owned(), "$$".to_owned())
    } else {
        let fence = "`".repeat(longest_run(source, '`').max(2) + 1);
        (format!("{fence}math"), fence)
    };
    let mut lines = vec![open];
    lines.extend(source.lines().map(str::to_owned));
    lines.push(close);
    lines
}

/// Whether the source between `$$` lines is read back, by the import's own reader, as this one formula.
fn survives_dollars(source: &str) -> bool {
    use pulldown_cmark::{Event, Parser, Tag, TagEnd};
    let text = format!("$$\n{source}\n$$\n");
    let mut events = Parser::new_ext(&text, crate::import::markdown::options());
    matches!(
        (events.next(), events.next(), events.next(), events.next()),
        (
            Some(Event::Start(Tag::Paragraph)),
            Some(Event::DisplayMath(read)),
            Some(Event::End(TagEnd::Paragraph)),
            None,
        ) if read.trim() == source
    )
}

fn formula_source(attributes: &std::collections::BTreeMap<String, Value>) -> &str {
    attributes
        .get("source")
        .and_then(Value::as_str)
        .map_or("", str::trim)
}

/// A formula within text as `$…$`. One with a `$` of its own, or a line break, would not survive
/// that form: it is written as code, its text kept.
fn inline_formula(attributes: &std::collections::BTreeMap<String, Value>) -> String {
    let source = formula_source(attributes);
    if source.is_empty() {
        return String::new();
    }
    if source.contains(['$', '\n', '\r']) {
        let flat = source.replace(['\n', '\r'], " ");
        let ticks = "`".repeat(longest_run(&flat, '`') + 1);
        return format!("{ticks} {flat} {ticks}");
    }
    format!("${source}$")
}

fn table(rows: &[Node], links: &dyn Links) -> Vec<String> {
    let cells: Vec<Vec<String>> = rows
        .iter()
        .filter_map(|row| match row {
            Node::Element {
                element, children, ..
            } if element == "tableRow" => Some(
                children
                    .iter()
                    .map(|cell| match cell {
                        Node::Element { children, .. } => children
                            .iter()
                            .map(|paragraph| match paragraph {
                                Node::Element { children, .. } => inline_text(children, links),
                                Node::Text { .. } => String::new(),
                            })
                            .collect::<Vec<_>>()
                            .join("<br>")
                            .replace('\n', "<br>")
                            .replace('|', "\\|"),
                        Node::Text { .. } => String::new(),
                    })
                    .collect(),
            ),
            _ => None,
        })
        .collect();
    let width = cells.iter().map(Vec::len).max().unwrap_or(0);
    if width == 0 {
        return Vec::new();
    }
    let line = |row: &[String]| {
        let padded: Vec<&str> = (0..width)
            .map(|index| row.get(index).map_or("", String::as_str))
            .collect();
        format!("| {} |", padded.join(" | "))
    };
    // Markdown tables need a header row: the first row is it.
    let mut lines = Vec::with_capacity(cells.len() + 1);
    lines.push(line(cells.first().map_or(&[][..], Vec::as_slice)));
    lines.push(format!("|{}", " --- |".repeat(width)));
    lines.extend(cells.iter().skip(1).map(|row| line(row)));
    lines
}

fn image(attributes: &std::collections::BTreeMap<String, Value>, links: &dyn Links) -> Vec<String> {
    let text = |key: &str| {
        attributes
            .get(key)
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned()
    };
    let url = text("url");
    if url.is_empty() {
        return Vec::new();
    }
    let target = url
        .strip_prefix(ATTACHMENT_SCHEME)
        .and_then(|hash| links.attachment(hash))
        .unwrap_or(url);
    let caption = text("caption");
    let alt = if caption.is_empty() {
        text("name")
    } else {
        caption
    };
    vec![format!("![{}]({})", escape(&alt), destination(&target))]
}

/// A file block (MED-02) as a link to the exported file, its caption below.
fn file(attributes: &std::collections::BTreeMap<String, Value>, links: &dyn Links) -> Vec<String> {
    let text = |key: &str| {
        attributes
            .get(key)
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned()
    };
    let url = text("url");
    if url.is_empty() {
        return Vec::new();
    }
    let target = url
        .strip_prefix(ATTACHMENT_SCHEME)
        .and_then(|hash| links.attachment(hash))
        .unwrap_or_else(|| url.clone());
    let name = Some(text("name"))
        .filter(|name| !name.is_empty())
        .unwrap_or(url);
    let mut lines = vec![format!("[{}]({})", escape(&name), destination(&target))];
    let caption = text("caption");
    if !caption.is_empty() {
        lines.push(String::new());
        lines.push(escape(&caption));
    }
    lines
}

/// Inline content (text runs and inline elements such as page links) as Markdown.
fn inline_text(nodes: &[Node], links: &dyn Links) -> String {
    let mut out = String::new();
    for node in nodes {
        match node {
            Node::Text { text } => {
                for run in text {
                    out.push_str(&run_markdown(run));
                }
            }
            Node::Element {
                element,
                attributes,
                children,
            } if element == "pageRef" => {
                let id = attributes
                    .get("pageId")
                    .and_then(Value::as_str)
                    .unwrap_or("");
                let title = links.title(id).unwrap_or_default();
                match links.page(id) {
                    Some(target) => {
                        out.push_str(&format!("[{}]({})", escape(&title), destination(&target)));
                    }
                    None => out.push_str(&escape(&title)),
                }
                let _ = children;
            }
            Node::Element {
                element,
                attributes,
                ..
            } if element == "inlineMath" => out.push_str(&inline_formula(attributes)),
            // A date within text (ED-25) as its stored day, which every program reads alike. A value
            // that is no day stays in the text as it is, so the export loses nothing.
            Node::Element {
                element,
                attributes,
                ..
            } if element == crate::crdt_text::DATE_INLINE => {
                let day = attributes
                    .get(crate::crdt_text::DATE_DAY)
                    .and_then(Value::as_str)
                    .unwrap_or("");
                if crate::crdt_text::stored_day(day).is_some() {
                    out.push_str(day);
                } else {
                    out.push_str(&escape(day));
                }
            }
            Node::Element { children, .. } => out.push_str(&inline_text(children, links)),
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

/// One text run with its formatting. Spaces at the edges stay outside the markers, otherwise
/// Markdown would not see them as formatting.
fn run_markdown(run: &Run) -> String {
    let text = run.insert.as_str();
    let inner = text.trim_matches(' ');
    if inner.is_empty() {
        return text.to_owned();
    }
    let start = text.len() - text.trim_start_matches(' ').len();
    let (lead, trail) = (&text[..start], &text[start + inner.len()..]);
    let mut body = if has(run, "code") {
        let flat = inner.replace('\n', " ");
        let ticks = "`".repeat(longest_run(&flat, '`') + 1);
        let pad = if flat.starts_with('`') || flat.ends_with('`') {
            " "
        } else {
            ""
        };
        format!("{ticks}{pad}{flat}{pad}{ticks}")
    } else {
        escape(inner)
    };
    if has(run, "strike") {
        body = format!("~~{body}~~");
    }
    if has(run, "italic") {
        body = format!("*{body}*");
    }
    if has(run, "bold") {
        body = format!("**{body}**");
    }
    // Markdown has no syntax for these; it allows the HTML elements of the same meaning. Outside the
    // markers: `**` between a letter and `<` would be no emphasis (`mc**<sup>2</sup>**`).
    if has(run, "underline") {
        body = format!("<u>{body}</u>");
    }
    if has(run, "superscript") {
        body = format!("<sup>{body}</sup>");
    }
    if has(run, "subscript") {
        body = format!("<sub>{body}</sub>");
    }
    if let Some(href) = run
        .attributes
        .get("link")
        .and_then(|link| link.get("href"))
        .and_then(Value::as_str)
    {
        body = format!("[{body}]({})", destination(href));
    }
    format!("{lead}{body}{trail}")
}

fn longest_run(text: &str, wanted: char) -> usize {
    let mut longest = 0;
    let mut current = 0;
    for c in text.chars() {
        current = if c == wanted { current + 1 } else { 0 };
        longest = longest.max(current);
    }
    longest
}

/// Characters that would otherwise start formatting, links or HTML.
pub(super) fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        // `$` would start a formula (ED-16).
        if matches!(
            c,
            '\\' | '`' | '*' | '_' | '[' | ']' | '<' | '>' | '~' | '$'
        ) {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

/// A line that would start a heading, quote, list or rule is kept a plain line.
fn escape_line_start(line: &str) -> String {
    let trimmed = line.trim_start();
    let first = trimmed.chars().next();
    if matches!(first, Some('#' | '-' | '+' | '=')) {
        let at = line.len() - trimmed.len();
        return format!("{}\\{}", &line[..at], &line[at..]);
    }
    let digits = trimmed.chars().take_while(char::is_ascii_digit).count();
    if digits > 0 && matches!(trimmed[digits..].chars().next(), Some('.' | ')')) {
        let at = line.len() - trimmed.len() + digits;
        return format!("{}\\{}", &line[..at], &line[at..]);
    }
    line.to_owned()
}

/// A link target in angle brackets (allows spaces); `%`, `#` and `?` are encoded so that file
/// names with them still point to the file, `<` and `>` so that the brackets hold.
pub fn destination(target: &str) -> String {
    let mut out = String::with_capacity(target.len() + 2);
    out.push('<');
    for c in target.chars() {
        match c {
            '%' => out.push_str("%25"),
            '#' if !target.contains("://") && !target.starts_with("mailto:") => out.push_str("%23"),
            '?' if !target.contains("://") => out.push_str("%3F"),
            '<' => out.push_str("%3C"),
            '>' => out.push_str("%3E"),
            '\n' | '\r' => {}
            c => out.push(c),
        }
    }
    out.push('>');
    out
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::*;

    fn run(text: &str, marks: &[&str]) -> Run {
        Run {
            insert: text.into(),
            attributes: marks
                .iter()
                .map(|mark| ((*mark).to_owned(), Value::Object(Default::default())))
                .collect(),
        }
    }

    #[test]
    fn formatting_keeps_spaces_outside_and_escapes_text() {
        assert_eq!(run_markdown(&run("fett ", &["bold"])), "**fett** ");
        assert_eq!(
            run_markdown(&run("beides", &["bold", "italic"])),
            "***beides***"
        );
        assert_eq!(run_markdown(&run("a*b_c", &[])), "a\\*b\\_c");
        assert_eq!(
            run_markdown(&run("2", &["superscript", "bold"])),
            "<sup>**2**</sup>"
        );
        assert_eq!(run_markdown(&run(" 2 ", &["subscript"])), " <sub>2</sub> ");
        assert_eq!(run_markdown(&run("x `y`", &["code"])), "`` x `y` ``");
        assert_eq!(escape_line_start("# kein Titel"), "\\# kein Titel");
        assert_eq!(escape_line_start("1. kein Punkt"), "1\\. kein Punkt");
    }

    #[test]
    fn link_targets_with_spaces_and_special_characters() {
        assert_eq!(
            destination("Ordner/C# Notizen.md"),
            "<Ordner/C%23 Notizen.md>"
        );
        assert_eq!(
            destination("https://example.org/a?b#c"),
            "<https://example.org/a?b#c>"
        );
        let mut attributes = BTreeMap::new();
        attributes.insert("level".to_owned(), Value::from(2));
        // An empty heading, like an empty paragraph, leaves nothing behind.
        assert!(block("heading", &attributes, &[], 0, Vec::new(), &NoLinks, "").is_empty());
    }

    #[test]
    fn a_file_block_links_to_the_exported_file() {
        struct Files;
        impl Links for Files {
            fn page(&self, _: &str) -> Option<String> {
                None
            }
            fn title(&self, _: &str) -> Option<String> {
                None
            }
            fn attachment(&self, hash: &str) -> Option<String> {
                Some(format!("Anhänge/{hash} Rechnung.pdf"))
            }
        }
        let mut attributes = BTreeMap::new();
        attributes.insert("name".to_owned(), Value::from("Rechnung *März*.pdf"));
        attributes.insert("url".to_owned(), Value::from("attachment:abc"));
        attributes.insert("caption".to_owned(), Value::from("Bezahlt"));
        assert_eq!(
            block("file", &attributes, &[], 0, Vec::new(), &Files, ""),
            vec![
                "[Rechnung \\*März\\*.pdf](<Anhänge/abc Rechnung.pdf>)".to_owned(),
                String::new(),
                "Bezahlt".to_owned(),
            ]
        );
        // Not uploaded yet: nothing to link.
        attributes.insert("url".to_owned(), Value::from(""));
        assert!(block("file", &attributes, &[], 0, Vec::new(), &Files, "").is_empty());
    }

    fn node(name: &str, attributes: &[(&str, &str)], children: Vec<Node>) -> Node {
        Node::Element {
            element: name.into(),
            attributes: attributes
                .iter()
                .map(|(key, value)| ((*key).to_owned(), Value::from(*value)))
                .collect(),
            children,
        }
    }

    /// A block as the editor stores it, with its text and sub-blocks.
    fn stored(kind: &str, attributes: &[(&str, &str)], text: &str, nested: Vec<Node>) -> Node {
        let inline = vec![Node::Text {
            text: vec![run(text, &[])],
        }];
        let mut children = vec![node(kind, attributes, inline)];
        if !nested.is_empty() {
            children.push(node("blockGroup", &[], nested));
        }
        node("blockContainer", &[("id", "b")], children)
    }

    #[test]
    fn a_notice_box_is_a_markdown_alert_and_comes_back_as_one() {
        let content = vec![node(
            "blockGroup",
            &[],
            vec![
                stored(
                    "callout",
                    &[("kind", "warning")],
                    "Achtung",
                    vec![stored("bulletListItem", &[], "Darin", vec![])],
                ),
                stored("callout", &[], "Ohne Art", vec![]),
                stored("paragraph", &[], "Danach", vec![]),
            ],
        )];
        let text = page("Plan", &content, &NoLinks);
        assert_eq!(
            text,
            "# Plan\n\n> [!WARNING]\n> Achtung\n>\n> - Darin\n\n> [!NOTE]\n> Ohne Art\n\nDanach\n"
        );
        assert_eq!(
            crate::import::markdown::tests::read(&text),
            vec![
                "heading: Plan",
                "callout[warning]: Achtung",
                "  bulletListItem: Darin",
                "callout[note]: Ohne Art",
                "paragraph: Danach",
            ]
        );
        // A kind the app does not know is a plain note.
        let odd = BTreeMap::from([("kind".to_owned(), Value::from("seltsam"))]);
        assert_eq!(
            block("callout", &odd, &[], 0, Vec::new(), &NoLinks, ""),
            vec!["> [!NOTE]".to_owned()]
        );
    }

    #[test]
    fn dates_are_written_as_their_day() {
        let date = |day: &str| node("date", &[("day", day)], Vec::new());
        let text = |part: &str| Node::Text {
            text: vec![run(part, &[])],
        };
        let paragraph = node(
            "paragraph",
            &[],
            vec![
                text("Abgabe am "),
                date("2026-12-04"),
                text(" oder "),
                date("*bald*"),
                text(" später"),
            ],
        );
        let content = vec![node(
            "blockGroup",
            &[],
            vec![node("blockContainer", &[("id", "a")], vec![paragraph])],
        )];
        assert_eq!(
            page("Termine", &content, &NoLinks),
            "# Termine\n\nAbgabe am 2026-12-04 oder \\*bald\\* später\n"
        );
    }

    #[test]
    fn formulas_are_written_with_dollars_and_come_back_as_formulas() {
        let formula = |kind: &str, source: &str| node(kind, &[("source", source)], Vec::new());
        let paragraph = node(
            "paragraph",
            &[],
            vec![
                Node::Text {
                    text: vec![run("Fläche ", &[])],
                },
                formula("inlineMath", "\\pi r^2"),
                Node::Text {
                    text: vec![run(" kostet $5", &[])],
                },
            ],
        );
        let content = vec![node(
            "blockGroup",
            &[],
            vec![
                node(
                    "blockContainer",
                    &[("id", "a")],
                    vec![formula("math", "\\int_0^1 x\\,dx")],
                ),
                node("blockContainer", &[("id", "b")], vec![paragraph]),
                node("blockContainer", &[("id", "c")], vec![formula("math", "")]),
            ],
        )];
        let text = page("Mathe", &content, &NoLinks);
        assert_eq!(
            text,
            "# Mathe\n\n$$\n\\int_0^1 x\\,dx\n$$\n\nFläche $\\pi r^2$ kostet \\$5\n"
        );
        assert_eq!(
            crate::import::markdown::tests::read(&text),
            vec![
                "heading: Mathe",
                "math[\\int_0^1 x\\,dx]: ",
                "paragraph: Fläche $\\pi r^2$ kostet $5",
            ]
        );
        // What would not survive the dollars goes into a code block marked `math`, word for word, and
        // comes back as the same formula: a `$$` of its own, a blank line, a line that starts a list,
        // a heading or an underline.
        let odd = BTreeMap::from([("source".to_owned(), Value::from("a $$ b"))]);
        assert_eq!(math_block(&odd), vec!["```math", "a $$ b", "```"]);
        for source in ["a $$ b", "a \\\\\n\nb", "x^2\n+ y^2", "a\n# b", "a\n==="] {
            let attributes = BTreeMap::from([("source".to_owned(), Value::from(source))]);
            let written = math_block(&attributes);
            assert_eq!(written.first().map(String::as_str), Some("```math"));
            assert_eq!(
                crate::import::markdown::tests::read(&written.join("\n")),
                vec![format!("math[{source}]: ")]
            );
        }
        let lines = BTreeMap::from([("source".to_owned(), Value::from("a = b\\\\\nc = d"))]);
        assert_eq!(math_block(&lines), vec!["$$", "a = b\\\\", "c = d", "$$"]);
        let dollar = BTreeMap::from([("source".to_owned(), Value::from("x$y"))]);
        assert_eq!(inline_formula(&dollar), "` x$y `");
    }

    #[test]
    fn a_language_that_would_break_the_fence_is_left_out() {
        let code = |language: &str| {
            let attributes = BTreeMap::from([("language".to_owned(), Value::from(language))]);
            let inline = vec![Node::Text {
                text: vec![run("x = 1", &[])],
            }];
            code_block(&attributes, &inline)
        };
        assert_eq!(code(" Py ")[0], "```Py");
        assert_eq!(code("text")[0], "```");
        assert_eq!(code("a`b")[0], "```");
        assert_eq!(code("a\nb")[0], "```");
        // The page around it stays as it was after the way back.
        let text = format!("{}\n\nDanach\n", code("a`b").join("\n"));
        assert_eq!(
            crate::import::markdown::tests::read(&text),
            vec!["codeBlock: x = 1", "paragraph: Danach"]
        );
    }

    struct NoLinks;
    impl Links for NoLinks {
        fn page(&self, _: &str) -> Option<String> {
            None
        }
        fn title(&self, _: &str) -> Option<String> {
            None
        }
        fn attachment(&self, _: &str) -> Option<String> {
            None
        }
    }
}
