//! Calendar files (ICS, RFC 5545) as Apple, Google, Outlook, Thunderbird and GNOME export them
//! (M19-5, D-93): an own small reader (spike S7: 10 ms instead of 2.8 s for 5,000 events), repeats
//! with `rrule`, time zones with `chrono-tz`. Read only: the app never writes these files.

mod expand;
mod reader;
mod zones;

pub use expand::{Occurrence, When, duration, occurrences};
pub use zones::zone;

/// The name a calendar file gives itself (X-WR-CALNAME, written by Apple, Google and Outlook).
pub fn calendar_name(text: &str) -> Option<String> {
    reader::unfold(text)
        .iter()
        .take_while(|line| !line.trim().eq_ignore_ascii_case("BEGIN:VEVENT"))
        .filter_map(|line| reader::parse_property(line))
        .find(|property| property.name == "X-WR-CALNAME")
        .map(|property| reader::unescape(property.value.trim()))
        .filter(|name| !name.is_empty())
}

/// Whether a text is a calendar file at all (before it is kept as a calendar).
pub fn is_calendar(text: &str) -> bool {
    text.lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .is_some_and(|line| line.eq_ignore_ascii_case("BEGIN:VCALENDAR"))
}
