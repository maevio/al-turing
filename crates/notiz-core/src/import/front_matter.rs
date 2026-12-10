//! YAML front matter at the start of a Markdown file (`---` … `---`), as the Markdown export and many
//! Markdown tools write it. Its tags become the page's tags (D-144); every other field is kept as
//! text, since a page has no place for it. Only the little of YAML is read that tags are written in:
//! a list below `tags:` (`- name`), a list in brackets (`[a, b]`) or names after `tags:` separated by
//! commas. A block that does not look like YAML is no front matter: the text then stays as it is.

use std::collections::HashSet;

use crate::tags;

pub struct FrontMatter {
    /// The names of the tags, cleaned, each once.
    pub tags: Vec<String>,
    /// The lines of the other fields; `None` if there are none.
    pub rest: Option<String>,
    /// All lines between the markers, for a page that cannot have tags.
    pub all: String,
}

/// Splits front matter off a Markdown text; `None` if the text does not start with any.
pub fn split(text: &str) -> Option<(FrontMatter, &str)> {
    let body = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut lines = body.split_inclusive('\n');
    if lines.next()?.trim_end() != "---" {
        return None;
    }
    let mut offset = body.find('\n')? + 1;
    let mut inner: Vec<&str> = Vec::new();
    for line in lines {
        offset += line.len();
        let bare = line.trim_end();
        if bare == "---" || bare == "..." {
            // At least one field: two dividers with nothing or a list between them stay dividers.
            if !inner.iter().all(|line| looks_like_yaml(line))
                || !inner.iter().any(|line| key_of(line).is_some())
            {
                return None;
            }
            return Some((read(&inner), &body[offset..]));
        }
        inner.push(line.trim_end_matches(['\n', '\r']));
    }
    // Never closed: a line, not front matter.
    None
}

/// A line that can stand in front matter: empty, a comment, indented, a list item or `key: value`.
fn looks_like_yaml(line: &str) -> bool {
    let trimmed = line.trim();
    trimmed.is_empty()
        || trimmed.starts_with('#')
        || line.starts_with([' ', '\t'])
        || trimmed == "-"
        || trimmed.starts_with("- ")
        || key_of(line).is_some()
}

/// The key of a `key: value` line at the top level.
fn key_of(line: &str) -> Option<&str> {
    if line.starts_with([' ', '\t', '-', '#']) {
        return None;
    }
    let (key, rest) = line.split_once(':')?;
    let key = key.trim();
    (!key.is_empty() && (rest.is_empty() || rest.starts_with([' ', '\t']))).then_some(key)
}

fn read(lines: &[&str]) -> FrontMatter {
    let mut names = Vec::new();
    let mut rest: Vec<&str> = Vec::new();
    let mut at = 0;
    while at < lines.len() {
        let line = lines[at];
        at += 1;
        let is_tags = key_of(line)
            .is_some_and(|key| key.eq_ignore_ascii_case("tags") || key.eq_ignore_ascii_case("tag"));
        if !is_tags {
            rest.push(line);
            continue;
        }
        // The value: on the same line, and in the indented or listed lines below it.
        let mut value = line
            .split_once(':')
            .map_or("", |(_, value)| value)
            .to_owned();
        let mut items: Vec<&str> = Vec::new();
        while let Some(next) = lines.get(at) {
            let trimmed = next.trim_start();
            if next.starts_with([' ', '\t']) && !trimmed.starts_with('-') {
                value.push(' ');
                value.push_str(trimmed);
            } else if trimmed == "-" || trimmed.starts_with("- ") {
                items.push(&trimmed[1..]);
            } else {
                break;
            }
            at += 1;
        }
        let value = without_comment(value.trim());
        if let Some(list) = value.strip_prefix('[') {
            names.extend(flow_items(list).iter().map(|item| unquoted(item)));
        } else if !value.is_empty() {
            names.extend(unquoted(value).split(',').map(str::to_owned));
        }
        names.extend(
            items
                .iter()
                .map(|item| unquoted(without_comment(item.trim()))),
        );
    }
    let mut seen = HashSet::new();
    let tags = names
        .iter()
        .map(|name| tags::clean_name(name.strip_prefix('#').unwrap_or(name)))
        .filter(|name| !name.is_empty() && seen.insert(tags::name_key(name)))
        .collect();
    while rest.last().is_some_and(|line| line.trim().is_empty()) {
        rest.pop();
    }
    FrontMatter {
        tags,
        rest: rest
            .iter()
            .any(|line| !line.trim().is_empty())
            .then(|| rest.join("\n")),
        all: lines.join("\n"),
    }
}

/// A value without a comment after it (` # …`); quotes protect a `#` inside them.
fn without_comment(value: &str) -> &str {
    let mut quote = None;
    let mut previous = ' ';
    for (at, c) in value.char_indices() {
        match (quote, c) {
            (None, '"' | '\'') => quote = Some(c),
            (Some(open), _) if c == open && previous != '\\' => quote = None,
            (None, '#') if previous.is_whitespace() => return value[..at].trim_end(),
            _ => {}
        }
        previous = c;
    }
    value
}

/// The items of a list in brackets (after the `[`), up to its `]`; commas in quotes stay.
fn flow_items(list: &str) -> Vec<String> {
    let mut items = Vec::new();
    let mut item = String::new();
    let mut quote = None;
    let mut escaped = false;
    for c in list.chars() {
        match quote {
            Some(open) => {
                item.push(c);
                if escaped {
                    escaped = false;
                } else if c == '\\' && open == '"' {
                    escaped = true;
                } else if c == open {
                    quote = None;
                }
            }
            None => match c {
                '"' | '\'' => {
                    quote = Some(c);
                    item.push(c);
                }
                ',' => items.push(std::mem::take(&mut item)),
                ']' => break,
                c => item.push(c),
            },
        }
    }
    items.push(item);
    items
        .into_iter()
        .map(|item| item.trim().to_owned())
        .collect()
}

/// A scalar without its quotes: `"…"` with its escapes, `'…'` with `''` for a quote, or plain.
fn unquoted(value: &str) -> String {
    let value = value.trim();
    if let Some(inner) = value
        .strip_prefix('"')
        .and_then(|rest| rest.strip_suffix('"'))
    {
        let mut text = String::new();
        let mut chars = inner.chars();
        while let Some(c) = chars.next() {
            if c != '\\' {
                text.push(c);
                continue;
            }
            match chars.next() {
                Some('n' | 't' | 'r') => text.push(' '),
                Some('u') => {
                    let code: String = chars.by_ref().take(4).collect();
                    if let Some(c) = u32::from_str_radix(&code, 16).ok().and_then(char::from_u32) {
                        text.push(c);
                    }
                }
                Some(other) => text.push(other),
                None => {}
            }
        }
        return text;
    }
    if let Some(inner) = value
        .strip_prefix('\'')
        .and_then(|rest| rest.strip_suffix('\''))
    {
        return inner.replace("''", "'");
    }
    value.to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tags_of(text: &str) -> Vec<String> {
        split(text)
            .map(|(matter, _)| matter.tags)
            .unwrap_or_default()
    }

    #[test]
    fn reads_the_tags_the_export_writes_and_what_is_below() {
        let text =
            "---\ntags:\n  - \"Projekt \\\"A\\\"\"\n  - \"C:\\\\Pfad\"\n---\n\n# Titel\n\nText";
        let (matter, rest) = split(text).unwrap();
        assert_eq!(matter.tags, vec!["Projekt \"A\"", "C:\\Pfad"]);
        assert_eq!(matter.rest, None);
        assert_eq!(rest, "\n# Titel\n\nText");
    }

    #[test]
    fn reads_the_other_ways_tags_are_written() {
        assert_eq!(
            tags_of("---\ntags: [eins, \"zwei, drei\", 'vier''s']\n---\n"),
            vec!["eins", "zwei, drei", "vier's"]
        );
        assert_eq!(
            tags_of("---\ntags: eins, zwei # Kommentar\n---\n"),
            vec!["eins", "zwei"]
        );
        assert_eq!(
            tags_of("---\nTags:\n- \"#Projekt\"\n- projekt\n-   Reise   Rom\n---\n"),
            vec!["Projekt", "Reise Rom"]
        );
        assert_eq!(
            tags_of("---\ntags: [lang,\n  liste]\n---\n"),
            vec!["lang", "liste"]
        );
        assert!(tags_of("---\ntitle: Ohne\n---\n").is_empty());
    }

    #[test]
    fn keeps_every_other_field_as_text() {
        let (matter, _) =
            split("---\ntitle: Reise\ntags:\n  - Urlaub\naliases:\n  - Rom\n\n---\nText").unwrap();
        assert_eq!(matter.tags, vec!["Urlaub"]);
        assert_eq!(
            matter.rest.as_deref(),
            Some("title: Reise\naliases:\n  - Rom")
        );
        assert_eq!(
            matter.all,
            "title: Reise\ntags:\n  - Urlaub\naliases:\n  - Rom\n"
        );
    }

    #[test]
    fn is_no_front_matter_unless_it_starts_the_text_closes_and_looks_like_yaml() {
        assert!(split("Text\n---\ntags: [a]\n---\n").is_none());
        assert!(split("---\ntags: [a]\n").is_none());
        // A rule and a paragraph between two rules are text.
        assert!(split("---\nEin Absatz zwischen Linien.\n---\n").is_none());
        // Two rules with nothing or a list between them: no field, so no front matter.
        assert!(split("---\n\n---\nText").is_none());
        assert!(split("---\n- Punkt\n---\nText").is_none());
        assert!(split("\u{feff}---\r\ntags: [a]\r\n---\r\nText").is_some());
        assert_eq!(
            tags_of("\u{feff}---\r\ntags: [a]\r\n---\r\nText"),
            vec!["a"]
        );
    }
}
