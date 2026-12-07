//! From the events of a file to what happens in a time window (D-93): dates in their time zones,
//! repeats (RRULE, RDATE) without the excluded dates (EXDATE), single dates moved or cancelled
//! (RECURRENCE-ID), cancelled events left out. A floating day stays a day (G6); a time without a
//! zone is read in the zone of this device. Nothing in a file can make the whole file fail: what
//! cannot be read is left out.

use std::collections::{HashMap, HashSet};

use chrono::{DateTime, LocalResult, NaiveDate, NaiveDateTime, TimeDelta, TimeZone, Utc};
use chrono_tz::Tz;
use rrule::RRuleSet;

use super::reader::{self, Property, RawEvent};
use super::zones;

/// Occurrences one repeating event gives at most in one window (a rule every minute stays bounded).
const PER_EVENT: u16 = 2000;

/// When something happens: a floating day, or an instant.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum When {
    Day(NaiveDate),
    At(DateTime<Utc>),
}

impl When {
    /// As the app stores dates: "2026-11-10" for a day, RFC 3339 in UTC for an instant.
    pub fn text(self) -> String {
        match self {
            When::Day(day) => day.format("%Y-%m-%d").to_string(),
            When::At(at) => at.format("%Y-%m-%dT%H:%M:%SZ").to_string(),
        }
    }

    /// The earliest instant it may mean: a floating day begins first at UTC+14.
    fn earliest(self) -> DateTime<Utc> {
        match self {
            When::Day(day) => day.and_time(chrono::NaiveTime::MIN).and_utc() - TimeDelta::hours(14),
            When::At(at) => at,
        }
    }

    /// The latest instant it may mean: a floating day begins last at UTC-12.
    fn latest(self) -> DateTime<Utc> {
        match self {
            When::Day(day) => day.and_time(chrono::NaiveTime::MIN).and_utc() + TimeDelta::hours(12),
            When::At(at) => at,
        }
    }

    fn plus(self, length: TimeDelta) -> Option<When> {
        match self {
            When::Day(day) => day.checked_add_signed(length).map(When::Day),
            When::At(at) => at.checked_add_signed(length).map(When::At),
        }
    }
}

/// One occurrence in the window, ready for the calendar.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Occurrence {
    pub uid: String,
    pub title: String,
    pub start: When,
    /// Exclusive; a day ends at the start of the next one; an instant without length ends at its start.
    pub end: When,
    pub location: Option<String>,
}

/// Where a date was given, so that repeats keep their wall-clock time across daylight saving.
#[derive(Debug, Clone, Copy)]
enum Place {
    Day,
    Utc,
    Zone(Tz),
}

#[derive(Debug, Clone)]
struct Parsed {
    uid: String,
    title: String,
    location: Option<String>,
    start: When,
    place: Place,
    end: When,
    rule: Option<String>,
    exdates: Vec<When>,
    rdates: Vec<When>,
    recurrence_id: Option<When>,
    cancelled: bool,
}

/// A wall-clock time in a zone; in the gap of a clock change it moves to the first valid instant.
fn in_zone(wall: NaiveDateTime, zone: Tz) -> Option<DateTime<Utc>> {
    let at = match zone.from_local_datetime(&wall) {
        LocalResult::Single(at) | LocalResult::Ambiguous(at, _) => at,
        LocalResult::None => zone
            .from_local_datetime(&wall.checked_add_signed(TimeDelta::hours(1))?)
            .earliest()?,
    };
    Some(at.with_timezone(&Utc))
}

fn parse_value(value: &str, tzid: Option<&str>, is_date: bool, local: Tz) -> Option<(When, Place)> {
    let value = value.trim();
    if is_date || value.len() == 8 {
        let day = NaiveDate::parse_from_str(value, "%Y%m%d").ok()?;
        return Some((When::Day(day), Place::Day));
    }
    if let Some(utc) = value.strip_suffix(['Z', 'z']) {
        let wall = NaiveDateTime::parse_from_str(utc, "%Y%m%dT%H%M%S").ok()?;
        return Some((When::At(wall.and_utc()), Place::Utc));
    }
    let wall = NaiveDateTime::parse_from_str(value, "%Y%m%dT%H%M%S").ok()?;
    // An unknown zone name is read in the zone of this device rather than losing the event.
    let zone = tzid.and_then(zones::zone).unwrap_or(local);
    Some((When::At(in_zone(wall, zone)?), Place::Zone(zone)))
}

fn date_of(property: &Property, local: Tz) -> Option<(When, Place)> {
    parse_value(
        &property.value,
        property.param("TZID"),
        property.param("VALUE") == Some("DATE"),
        local,
    )
}

/// EXDATE and RDATE may list several dates, comma-separated.
fn dates_of<'a>(properties: impl Iterator<Item = &'a Property>, local: Tz) -> Vec<When> {
    properties
        .flat_map(|property| {
            property.value.split(',').filter_map(move |value| {
                parse_value(
                    value,
                    property.param("TZID"),
                    property.param("VALUE") == Some("DATE"),
                    local,
                )
                .map(|(when, _)| when)
            })
        })
        .collect()
}

/// A DURATION such as "P1D", "PT1H30M" or "P2W" (RFC 5545 §3.3.6).
pub fn duration(text: &str) -> Option<TimeDelta> {
    let text = text.trim();
    let (negative, text) = match text.strip_prefix('-') {
        Some(rest) => (true, rest),
        None => (false, text.strip_prefix('+').unwrap_or(text)),
    };
    let mut total = TimeDelta::zero();
    let mut number = String::new();
    let mut in_time = false;
    for character in text.strip_prefix('P')?.chars() {
        if character.is_ascii_digit() {
            number.push(character);
            continue;
        }
        if character == 'T' {
            in_time = true;
            continue;
        }
        let count: i64 = number.parse().ok()?;
        number.clear();
        let part = match (character, in_time) {
            ('W', false) => TimeDelta::try_weeks(count),
            ('D', false) => TimeDelta::try_days(count),
            ('H', true) => TimeDelta::try_hours(count),
            ('M', true) => TimeDelta::try_minutes(count),
            ('S', true) => TimeDelta::try_seconds(count),
            _ => None,
        }?;
        total = total.checked_add(&part)?;
    }
    number
        .is_empty()
        .then_some(if negative { -total } else { total })
}

fn length(start: When, end: When) -> TimeDelta {
    match (start, end) {
        (When::Day(start), When::Day(end)) => end - start,
        (When::At(start), When::At(end)) => end - start,
        _ => TimeDelta::zero(),
    }
}

fn parse(raw: &RawEvent, local: Tz) -> Option<Parsed> {
    let (start, place) = raw.first("DTSTART").and_then(|p| date_of(p, local))?;
    let given_end = raw
        .first("DTEND")
        .and_then(|p| date_of(p, local))
        .map(|(when, _)| when)
        .or_else(|| {
            let length = duration(&raw.first("DURATION")?.value)?;
            start.plus(length)
        });
    // An end of another kind or before the start is a mistake in the file: then no length.
    let end = given_end
        .filter(|end| length(start, *end) > TimeDelta::zero() || *end == start)
        .unwrap_or(match start {
            When::Day(day) => day.succ_opt().map_or(start, When::Day),
            When::At(_) => start,
        });
    let text = |name: &str| raw.first(name).map(|p| reader::unescape(&p.value));
    Some(Parsed {
        uid: raw
            .first("UID")
            .map(|p| p.value.trim().to_owned())
            .unwrap_or_default(),
        title: text("SUMMARY").unwrap_or_default(),
        location: text("LOCATION").filter(|place| !place.trim().is_empty()),
        start,
        place,
        end,
        rule: raw.first("RRULE").map(|p| p.value.trim().to_owned()),
        exdates: dates_of(raw.all("EXDATE"), local),
        rdates: dates_of(raw.all("RDATE"), local),
        recurrence_id: raw
            .first("RECURRENCE-ID")
            .and_then(|p| date_of(p, local))
            .map(|(when, _)| when),
        cancelled: raw
            .first("STATUS")
            .is_some_and(|p| p.value.trim().eq_ignore_ascii_case("CANCELLED")),
    })
}

/// Whether two dates mean the same occurrence: equal, or a day and an instant on that day.
fn same(a: When, b: When, zone: Tz) -> bool {
    match (a, b) {
        (When::Day(day), When::At(at)) | (When::At(at), When::Day(day)) => {
            at.with_timezone(&zone).date_naive() == day
        }
        _ => a == b,
    }
}

/// UNTIL in the form the rule library wants beside our DTSTART: an instant in UTC.
fn normalized_rule(rule: &str, place: Place, local: Tz) -> String {
    rule.split(';')
        .map(|part| {
            let Some(value) = part
                .split_once('=')
                .filter(|(key, _)| key.trim().eq_ignore_ascii_case("UNTIL"))
                .map(|(_, value)| value.trim())
            else {
                return part.to_owned();
            };
            let zone = match place {
                Place::Zone(zone) => zone,
                _ => local,
            };
            let until = if value.len() == 8 {
                // A day: the rule runs through that whole day.
                NaiveDate::parse_from_str(value, "%Y%m%d")
                    .ok()
                    .and_then(|day| day.and_hms_opt(23, 59, 59))
                    .map(|end| match place {
                        Place::Day | Place::Utc => end.and_utc(),
                        Place::Zone(zone) => in_zone(end, zone).unwrap_or(end.and_utc()),
                    })
            } else {
                parse_value(value, None, false, zone).and_then(|(when, _)| match when {
                    When::At(at) => Some(at),
                    When::Day(_) => None,
                })
            };
            match until {
                Some(at) => format!("UNTIL={}", at.format("%Y%m%dT%H%M%SZ")),
                None => part.to_owned(),
            }
        })
        .collect::<Vec<_>>()
        .join(";")
}

/// The starts a rule gives between `after` and `before`; `None` if the rule cannot be read.
/// A COUNT above this reads as no limit: walking that many dates would stall the app.
const MAX_COUNT: u64 = 100_000;

/// The length of one step of a frequent rule; months and years are few enough to walk.
fn period(freq: &str, interval: i64) -> Option<TimeDelta> {
    match freq {
        "SECONDLY" => TimeDelta::try_seconds(interval),
        "MINUTELY" => TimeDelta::try_minutes(interval),
        "HOURLY" => TimeDelta::try_hours(interval),
        "DAILY" => TimeDelta::try_days(interval),
        "WEEKLY" => TimeDelta::try_weeks(interval),
        _ => None,
    }
}

/// The rule's parts by name (FREQ=…;INTERVAL=…), upper-cased names.
fn rule_parts(rule: &str) -> Vec<(String, String)> {
    rule.split(';')
        .filter_map(|part| part.split_once('='))
        .map(|(key, value)| (key.trim().to_ascii_uppercase(), value.trim().to_owned()))
        .collect()
}

/// The start to walk a rule from. The rule library walks every date from the first one: a rule every
/// second since 1900 would take hours (a broken or hostile file must not stall the app). For frequent
/// rules without a COUNT the start moves forward by whole steps to just before the window, so the
/// dates in the window stay exactly the same. An absurd COUNT is dropped for the same reason.
fn walk_from(event: &Parsed, rule: &str, after: DateTime<Utc>) -> (When, String) {
    let parts = rule_parts(rule);
    let get = |name: &str| {
        parts
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, v)| v.as_str())
    };
    let huge_count = get("COUNT")
        .and_then(|count| count.parse::<u64>().ok())
        .is_some_and(|count| count > MAX_COUNT);
    let rule = if huge_count {
        rule.split(';')
            .filter(|part| !part.trim().to_ascii_uppercase().starts_with("COUNT="))
            .collect::<Vec<_>>()
            .join(";")
    } else {
        rule.to_owned()
    };
    if get("COUNT").is_some() && !huge_count {
        return (event.start, rule);
    }
    let interval = get("INTERVAL")
        .and_then(|value| value.parse::<i64>().ok())
        .filter(|value| *value > 0)
        .unwrap_or(1);
    let Some(step) = get("FREQ").and_then(|freq| period(&freq.to_ascii_uppercase(), interval))
    else {
        return (event.start, rule);
    };
    // Two steps of room before the window, for dates a step spreads around its start (BYDAY …).
    let behind = after.signed_duration_since(event.start.earliest());
    let steps = behind.num_seconds() / step.num_seconds().max(1) - 2;
    if steps <= 0 {
        return (event.start, rule);
    }
    let Some(shift) = step
        .num_seconds()
        .checked_mul(steps)
        .and_then(TimeDelta::try_seconds)
    else {
        return (event.start, rule);
    };
    let moved = match (event.start, event.place) {
        (When::Day(day), _) => day.checked_add_signed(shift).map(When::Day),
        // In a zone the wall clock moves, so daily and weekly dates keep their time of day.
        (When::At(at), Place::Zone(zone)) => at
            .with_timezone(&zone)
            .naive_local()
            .checked_add_signed(shift)
            .and_then(|wall| in_zone(wall, zone))
            .map(When::At),
        (When::At(at), _) => at.checked_add_signed(shift).map(When::At),
    };
    (moved.unwrap_or(event.start), rule)
}

fn rule_starts(
    event: &Parsed,
    rule: &str,
    after: DateTime<Utc>,
    before: DateTime<Utc>,
    local: Tz,
) -> Option<Vec<When>> {
    let (start, rule) = walk_from(event, rule, after);
    let rule = rule.as_str();
    let dtstart = match (start, event.place) {
        // Days repeat in UTC, where no clock changes move them.
        (When::Day(day), _) => format!("DTSTART:{}T000000Z", day.format("%Y%m%d")),
        (When::At(at), Place::Zone(zone)) => format!(
            "DTSTART;TZID={}:{}",
            zone.name(),
            at.with_timezone(&zone).format("%Y%m%dT%H%M%S")
        ),
        (When::At(at), _) => format!("DTSTART:{}", at.format("%Y%m%dT%H%M%SZ")),
    };
    let text = format!(
        "{dtstart}\nRRULE:{}",
        normalized_rule(rule, event.place, local)
    );
    let set = text.parse::<RRuleSet>().ok()?;
    let window = set
        .after(after.with_timezone(&rrule::Tz::UTC))
        .before(before.with_timezone(&rrule::Tz::UTC));
    let starts = window
        .all(PER_EVENT)
        .dates
        .into_iter()
        .map(|date| {
            let at = date.with_timezone(&Utc);
            match event.start {
                When::Day(_) => When::Day(at.date_naive()),
                When::At(_) => When::At(at),
            }
        })
        .collect();
    Some(starts)
}

fn touches(start: When, end: When, from: DateTime<Utc>, to: DateTime<Utc>) -> bool {
    if start == end {
        return start.latest() >= from && start.earliest() < to;
    }
    start.earliest() < to && end.latest() > from
}

fn occurrence(event: &Parsed, start: When, end: When) -> Occurrence {
    Occurrence {
        uid: event.uid.clone(),
        title: event.title.clone(),
        start,
        end,
        location: event.location.clone(),
    }
}

/// Everything in `text` that touches [from, to), sorted by start, at most `limit` occurrences.
pub fn occurrences(
    text: &str,
    from: DateTime<Utc>,
    to: DateTime<Utc>,
    local: Tz,
    limit: usize,
) -> Vec<Occurrence> {
    let parsed: Vec<Parsed> = reader::events(text)
        .iter()
        .filter_map(|raw| parse(raw, local))
        .collect();
    let mut changed: HashMap<&str, Vec<&Parsed>> = HashMap::new();
    for event in parsed.iter().filter(|event| event.recurrence_id.is_some()) {
        changed.entry(event.uid.as_str()).or_default().push(event);
    }
    let mut masters: HashMap<&str, bool> = HashMap::new();
    let mut found = Vec::new();
    for event in parsed.iter().filter(|event| event.recurrence_id.is_none()) {
        masters.insert(event.uid.as_str(), event.cancelled);
        if event.cancelled {
            continue;
        }
        let length = length(event.start, event.end);
        let repeats = event.rule.is_some() || !event.rdates.is_empty();
        if !repeats {
            if touches(event.start, event.end, from, to) {
                found.push(occurrence(event, event.start, event.end));
            }
            continue;
        }
        let zone = match event.place {
            Place::Zone(zone) => zone,
            _ => local,
        };
        // Starts before the window still count while they last into it.
        let after = from - length - TimeDelta::days(1);
        let before = to + TimeDelta::days(1);
        // A rule nobody can read still shows the event once, at its start.
        let mut starts = event
            .rule
            .as_deref()
            .and_then(|rule| rule_starts(event, rule, after, before, local))
            .unwrap_or_else(|| vec![event.start]);
        starts.extend(event.rdates.iter().copied());
        starts.retain(|start| !event.exdates.iter().any(|ex| same(*start, *ex, zone)));
        let changes = changed.get(event.uid.as_str()).cloned().unwrap_or_default();
        let mut seen: HashSet<When> = HashSet::new();
        for start in starts {
            if !seen.insert(start) {
                continue;
            }
            // A date changed on its own replaces the one the rule gives.
            let replaced = changes.iter().any(|change| {
                change
                    .recurrence_id
                    .is_some_and(|original| same(start, original, zone))
            });
            if replaced {
                continue;
            }
            if let Some(end) = start.plus(length)
                && touches(start, end, from, to)
            {
                found.push(occurrence(event, start, end));
            }
        }
        // A moved date shows where it went, also if its original date lies outside the window.
        for change in &changes {
            if !change.cancelled && touches(change.start, change.end, from, to) {
                found.push(occurrence(change, change.start, change.end));
            }
        }
    }
    // Changed dates whose series is not in the file stand on their own.
    for (uid, changes) in &changed {
        if masters.contains_key(uid) {
            continue;
        }
        for change in changes {
            if !change.cancelled && touches(change.start, change.end, from, to) {
                found.push(occurrence(change, change.start, change.end));
            }
        }
    }
    found.sort_by(|a, b| {
        a.start
            .earliest()
            .cmp(&b.start.earliest())
            .then_with(|| a.title.cmp(&b.title))
    });
    found.truncate(limit);
    found
}
