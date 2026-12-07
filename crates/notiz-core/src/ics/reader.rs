//! The text level of an ICS file (RFC 5545): folded lines are joined, each line is split into
//! name, parameters and value, and the properties of every event are collected. One pass over the
//! file; nothing here knows about dates.

use std::collections::HashMap;

/// One content line: `NAME;PARAM=VALUE;…:VALUE`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Property {
    pub name: String,
    pub params: HashMap<String, String>,
    pub value: String,
}

impl Property {
    pub fn param(&self, name: &str) -> Option<&str> {
        self.params.get(name).map(String::as_str)
    }
}

/// The properties of one VEVENT in file order (some, like EXDATE, appear more than once).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RawEvent {
    pub properties: Vec<Property>,
}

impl RawEvent {
    pub fn first(&self, name: &str) -> Option<&Property> {
        self.properties
            .iter()
            .find(|property| property.name == name)
    }

    pub fn all<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a Property> + 'a {
        self.properties
            .iter()
            .filter(move |property| property.name == name)
    }
}

/// A line starting with a space or a tab continues the one before (folding, RFC 5545 §3.1).
pub fn unfold(text: &str) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for raw in text.split('\n') {
        let line = raw.strip_suffix('\r').unwrap_or(raw);
        if let Some(rest) = line.strip_prefix(' ').or_else(|| line.strip_prefix('\t'))
            && let Some(last) = lines.last_mut()
        {
            last.push_str(rest);
            continue;
        }
        if !line.is_empty() {
            lines.push(line.to_owned());
        }
    }
    lines
}

/// Splits at the first ':' outside double quotes (a quoted parameter may contain ':').
fn split_line(line: &str) -> Option<(&str, &str)> {
    let mut quoted = false;
    for (at, character) in line.char_indices() {
        match character {
            '"' => quoted = !quoted,
            ':' if !quoted => return Some((&line[..at], &line[at + 1..])),
            _ => {}
        }
    }
    None
}

/// Splits the head at ';' outside double quotes.
fn split_params(head: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut quoted = false;
    let mut start = 0;
    for (at, character) in head.char_indices() {
        match character {
            '"' => quoted = !quoted,
            ';' if !quoted => {
                parts.push(&head[start..at]);
                start = at + 1;
            }
            _ => {}
        }
    }
    parts.push(&head[start..]);
    parts
}

pub fn parse_property(line: &str) -> Option<Property> {
    let (head, value) = split_line(line)?;
    let parts = split_params(head);
    let name = parts.first()?.trim().to_ascii_uppercase();
    if name.is_empty() {
        return None;
    }
    let params = parts[1..]
        .iter()
        .filter_map(|part| part.split_once('='))
        .map(|(key, value)| {
            (
                key.trim().to_ascii_uppercase(),
                value.trim().trim_matches('"').to_owned(),
            )
        })
        .collect();
    Some(Property {
        name,
        params,
        value: value.to_owned(),
    })
}

/// Text values escape new lines, commas, semicolons and backslashes (RFC 5545 §3.3.11).
pub fn unescape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut characters = text.chars();
    while let Some(character) = characters.next() {
        if character != '\\' {
            out.push(character);
            continue;
        }
        match characters.next() {
            Some('n' | 'N') => out.push('\n'),
            Some(other) => out.push(other),
            None => out.push('\\'),
        }
    }
    out
}

/// Every VEVENT directly inside a VCALENDAR; time zones, to-dos and alarms are passed over, and an
/// alarm's properties never count as the event's.
pub fn events(text: &str) -> Vec<RawEvent> {
    let mut found = Vec::new();
    let mut open: Vec<String> = Vec::new();
    let mut current: Option<RawEvent> = None;
    for line in unfold(text) {
        let Some(property) = parse_property(&line) else {
            continue;
        };
        match property.name.as_str() {
            "BEGIN" => {
                let kind = property.value.trim().to_ascii_uppercase();
                if kind == "VEVENT" && open.last().map(String::as_str) == Some("VCALENDAR") {
                    current = Some(RawEvent::default());
                }
                open.push(kind);
            }
            "END" => {
                let kind = property.value.trim().to_ascii_uppercase();
                if kind == "VEVENT"
                    && open.len() == 2
                    && let Some(event) = current.take()
                {
                    found.push(event);
                }
                open.pop();
            }
            _ => {
                if open.last().map(String::as_str) == Some("VEVENT")
                    && let Some(event) = current.as_mut()
                {
                    event.properties.push(property);
                }
            }
        }
    }
    found
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    #[test]
    fn joins_folded_lines_and_reads_quoted_parameters() {
        let text = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Lange \r\n Besprechung\r\n\
                    DTSTART;TZID=\"W. Europe: Standard Time\";X=1:20261111T140000\r\n\
                    BEGIN:VALARM\r\nSUMMARY:Erinnerung\r\nEND:VALARM\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
        let events = events(text);
        assert_eq!(events.len(), 1);
        let event = &events[0];
        assert_eq!(event.first("SUMMARY").unwrap().value, "Lange Besprechung");
        assert_eq!(
            event.all("SUMMARY").count(),
            1,
            "the alarm's summary is not the event's"
        );
        let start = event.first("DTSTART").unwrap();
        assert_eq!(start.param("TZID"), Some("W. Europe: Standard Time"));
        assert_eq!(start.value, "20261111T140000");
    }

    #[test]
    fn unescapes_text() {
        assert_eq!(
            unescape(r"Raum 2\, oben\nTür \\ links"),
            "Raum 2, oben\nTür \\ links"
        );
    }

    #[test]
    fn skips_broken_lines_and_events_outside_a_calendar() {
        let text = "BEGIN:VEVENT\nSUMMARY:draußen\nEND:VEVENT\nBEGIN:VCALENDAR\nkein Doppelpunkt\n\
                    BEGIN:VEVENT\nSUMMARY:drinnen\nEND:VEVENT\nEND:VCALENDAR\n";
        let events = events(text);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].first("SUMMARY").unwrap().value, "drinnen");
    }
}
