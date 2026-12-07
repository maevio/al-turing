//! Reading calendar files (M19-5, D-93): the styles of Apple, Google and Outlook, repeats across a
//! daylight saving change, excluded, moved and cancelled dates, and files with mistakes.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Instant;

use chrono::{DateTime, TimeZone, Utc};
use chrono_tz::Tz;
use notiz_core::ics::{self, When};

const BERLIN: Tz = Tz::Europe__Berlin;

fn at(y: i32, mo: u32, d: u32, h: u32, mi: u32) -> DateTime<Utc> {
    Utc.with_ymd_and_hms(y, mo, d, h, mi, 0).single().unwrap()
}

fn texts(found: &[ics::Occurrence]) -> Vec<(String, String, String)> {
    found
        .iter()
        .map(|o| (o.start.text(), o.end.text(), o.title.clone()))
        .collect()
}

fn calendar(events: &str) -> String {
    format!(
        "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Blattwerk//Test//DE\r\n{events}END:VCALENDAR\r\n"
    )
}

const APPLE_STYLE: &str = "BEGIN:VTIMEZONE\r\nTZID:Europe/Berlin\r\nBEGIN:DAYLIGHT\r\nTZOFFSETFROM:+0100\r\n\
TZOFFSETTO:+0200\r\nDTSTART:19810329T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU\r\nEND:DAYLIGHT\r\n\
END:VTIMEZONE\r\nBEGIN:VEVENT\r\nUID:a-1\r\nDTSTAMP:20261101T090000Z\r\n\
DTSTART;TZID=Europe/Berlin:20261110T093000\r\nDTEND;TZID=Europe/Berlin:20261110T103000\r\n\
SUMMARY:Zahnarzt\r\nLOCATION:Praxis am Markt\\, 1. Stock\r\nBEGIN:VALARM\r\nTRIGGER:-PT15M\r\n\
ACTION:DISPLAY\r\nDESCRIPTION:Erinnerung\r\nEND:VALARM\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:a-2\r\n\
DTSTART;VALUE=DATE:20261112\r\nDTEND;VALUE=DATE:20261114\r\nSUMMARY:Kurzurlaub\r\nEND:VEVENT\r\n";

const GOOGLE_STYLE: &str = "BEGIN:VEVENT\r\nDTSTART:20261102T080000Z\r\nDTEND:20261102T083000Z\r\n\
RRULE:FREQ=WEEKLY;BYDAY=MO\r\nEXDATE:20261116T080000Z\r\nUID:weekly@example.com\r\nSUMMARY:Team-Runde\r\n\
END:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART:20261123T090000Z\r\nDTEND:20261123T093000Z\r\n\
UID:weekly@example.com\r\nRECURRENCE-ID:20261123T080000Z\r\nSUMMARY:Team-Runde (verschoben)\r\nEND:VEVENT\r\n";

const OUTLOOK_STYLE: &str = "BEGIN:VEVENT\r\nUID:040000008200E00074C5B7101A82E008\r\nSUMMARY:Projekt-Review\r\n\
DTSTART;TZID=W. Europe Standard Time:20261111T140000\r\nDTEND;TZID=W. Europe Standard Time:20261111T150000\r\n\
END:VEVENT\r\nBEGIN:VEVENT\r\nUID:holiday\r\nSUMMARY:Feiertag\r\nDTSTART;VALUE=DATE:20261231\r\n\
DTEND;VALUE=DATE:20270101\r\nEND:VEVENT\r\n";

#[test]
fn reads_the_styles_of_apple_google_and_outlook() {
    let november = (at(2026, 11, 1, 0, 0), at(2027, 1, 1, 0, 0));
    let apple = ics::occurrences(&calendar(APPLE_STYLE), november.0, november.1, BERLIN, 100);
    assert_eq!(
        texts(&apple),
        [
            (
                "2026-11-10T08:30:00Z".into(),
                "2026-11-10T09:30:00Z".into(),
                "Zahnarzt".into()
            ),
            (
                "2026-11-12".into(),
                "2026-11-14".into(),
                "Kurzurlaub".into()
            ),
        ]
    );
    assert_eq!(
        apple[0].location.as_deref(),
        Some("Praxis am Markt, 1. Stock")
    );

    let google = ics::occurrences(
        &calendar(GOOGLE_STYLE),
        november.0,
        at(2026, 12, 1, 0, 0),
        BERLIN,
        100,
    );
    assert_eq!(
        google
            .iter()
            .map(|o| (o.start.text(), o.title.as_str()))
            .collect::<Vec<_>>(),
        [
            ("2026-11-02T08:00:00Z".to_owned(), "Team-Runde"),
            ("2026-11-09T08:00:00Z".to_owned(), "Team-Runde"),
            ("2026-11-23T09:00:00Z".to_owned(), "Team-Runde (verschoben)"),
            ("2026-11-30T08:00:00Z".to_owned(), "Team-Runde"),
        ]
    );

    let outlook = ics::occurrences(
        &calendar(OUTLOOK_STYLE),
        november.0,
        november.1,
        BERLIN,
        100,
    );
    assert_eq!(
        texts(&outlook),
        [
            (
                "2026-11-11T13:00:00Z".into(),
                "2026-11-11T14:00:00Z".into(),
                "Projekt-Review".into()
            ),
            ("2026-12-31".into(), "2027-01-01".into(), "Feiertag".into()),
        ]
    );
}

#[test]
fn repeats_keep_their_local_time_across_daylight_saving() {
    // Weekly at 09:00 in Berlin; the clocks go back on 25 October 2026.
    let file = calendar(
        "BEGIN:VEVENT\r\nUID:w\r\nSUMMARY:Sport\r\nDTSTART;TZID=Europe/Berlin:20261019T090000\r\n\
         DURATION:PT1H\r\nRRULE:FREQ=WEEKLY;COUNT=3\r\nEND:VEVENT\r\n",
    );
    let found = ics::occurrences(
        &file,
        at(2026, 10, 1, 0, 0),
        at(2026, 12, 1, 0, 0),
        BERLIN,
        100,
    );
    assert_eq!(
        texts(&found),
        [
            (
                "2026-10-19T07:00:00Z".into(),
                "2026-10-19T08:00:00Z".into(),
                "Sport".into()
            ),
            (
                "2026-10-26T08:00:00Z".into(),
                "2026-10-26T09:00:00Z".into(),
                "Sport".into()
            ),
            (
                "2026-11-02T08:00:00Z".into(),
                "2026-11-02T09:00:00Z".into(),
                "Sport".into()
            ),
        ]
    );
}

#[test]
fn excluded_added_cancelled_and_moved_dates() {
    let file = calendar(
        "BEGIN:VEVENT\r\nUID:d\r\nSUMMARY:Täglich\r\nDTSTART;VALUE=DATE:20261102\r\n\
         RRULE:FREQ=DAILY;UNTIL=20261106\r\nEXDATE;VALUE=DATE:20261103,20261104\r\n\
         RDATE;VALUE=DATE:20261110\r\nEND:VEVENT\r\n\
         BEGIN:VEVENT\r\nUID:x\r\nSUMMARY:Abgesagt\r\nSTATUS:CANCELLED\r\nDTSTART:20261105T100000Z\r\nEND:VEVENT\r\n\
         BEGIN:VEVENT\r\nUID:z\r\nSUMMARY:Zoom\r\nDTSTART;TZID=Europe/Berlin:20261102T170000\r\n\
         DTEND;TZID=Europe/Berlin:20261102T180000\r\nRRULE:FREQ=WEEKLY\r\n\
         EXDATE;TZID=Europe/Berlin:20261109T170000\r\nEND:VEVENT\r\n\
         BEGIN:VEVENT\r\nUID:z\r\nRECURRENCE-ID;TZID=Europe/Berlin:20261116T170000\r\nSTATUS:CANCELLED\r\n\
         DTSTART;TZID=Europe/Berlin:20261116T170000\r\nSUMMARY:Zoom\r\nEND:VEVENT\r\n",
    );
    let found = ics::occurrences(
        &file,
        at(2026, 11, 1, 0, 0),
        at(2026, 11, 24, 0, 0),
        BERLIN,
        100,
    );
    assert_eq!(
        found
            .iter()
            .map(|o| (o.start.text(), o.title.as_str()))
            .collect::<Vec<_>>(),
        [
            ("2026-11-02".to_owned(), "Täglich"),
            ("2026-11-02T16:00:00Z".to_owned(), "Zoom"),
            ("2026-11-05".to_owned(), "Täglich"),
            ("2026-11-06".to_owned(), "Täglich"),
            ("2026-11-10".to_owned(), "Täglich"),
            ("2026-11-23T16:00:00Z".to_owned(), "Zoom"),
        ]
    );
}

#[test]
fn a_long_event_from_before_the_window_still_shows() {
    let file = calendar(
        "BEGIN:VEVENT\r\nUID:l\r\nSUMMARY:Elternzeit\r\nDTSTART;VALUE=DATE:20261001\r\n\
         DTEND;VALUE=DATE:20261201\r\nEND:VEVENT\r\n\
         BEGIN:VEVENT\r\nUID:r\r\nSUMMARY:Messe\r\nDTSTART;VALUE=DATE:20261028\r\nDURATION:P7D\r\n\
         RRULE:FREQ=YEARLY\r\nEND:VEVENT\r\n",
    );
    let found = ics::occurrences(
        &file,
        at(2026, 11, 2, 0, 0),
        at(2026, 11, 9, 0, 0),
        BERLIN,
        100,
    );
    assert_eq!(
        texts(&found),
        [
            (
                "2026-10-01".into(),
                "2026-12-01".into(),
                "Elternzeit".into()
            ),
            ("2026-10-28".into(), "2026-11-04".into(), "Messe".into()),
        ]
    );
}

#[test]
fn mistakes_in_a_file_leave_the_rest_readable() {
    let file = calendar(
        "BEGIN:VEVENT\r\nUID:1\r\nSUMMARY:Ohne Beginn\r\nEND:VEVENT\r\n\
         BEGIN:VEVENT\r\nUID:2\r\nSUMMARY:Kaputte Regel\r\nDTSTART:20261102T080000Z\r\nRRULE:FREQ=SOMETIMES\r\nEND:VEVENT\r\n\
         BEGIN:VEVENT\r\nUID:3\r\nSUMMARY:Unbekannte Zone\r\nDTSTART;TZID=Ortszeit:20261103T120000\r\nEND:VEVENT\r\n\
         BEGIN:VEVENT\r\nUID:4\r\nSUMMARY:Ende vor Beginn\r\nDTSTART:20261104T120000Z\r\nDTEND:20261104T110000Z\r\nEND:VEVENT\r\n\
         BEGIN:VEVENT\r\nUID:5\r\nSUMMARY:Datum kaputt\r\nDTSTART:2026-11-05\r\nEND:VEVENT\r\n",
    );
    let found = ics::occurrences(
        &file,
        at(2026, 11, 1, 0, 0),
        at(2026, 12, 1, 0, 0),
        BERLIN,
        100,
    );
    assert_eq!(
        texts(&found),
        [
            // A rule nobody can read shows the event once.
            (
                "2026-11-02T08:00:00Z".into(),
                "2026-11-02T08:00:00Z".into(),
                "Kaputte Regel".into()
            ),
            // A zone nobody knows is read as the zone of this device.
            (
                "2026-11-03T11:00:00Z".into(),
                "2026-11-03T11:00:00Z".into(),
                "Unbekannte Zone".into()
            ),
            (
                "2026-11-04T12:00:00Z".into(),
                "2026-11-04T12:00:00Z".into(),
                "Ende vor Beginn".into()
            ),
        ]
    );
    assert!(ics::is_calendar(&file));
    assert!(!ics::is_calendar("Hallo"));
}

#[test]
fn durations_read_as_the_standard_writes_them() {
    let minutes = |text: &str| ics::duration(text).map(|delta| delta.num_minutes());
    assert_eq!(minutes("PT1H30M"), Some(90));
    assert_eq!(minutes("P1D"), Some(1440));
    assert_eq!(minutes("P2W"), Some(20160));
    assert_eq!(minutes("-PT15M"), Some(-15));
    assert_eq!(minutes("P1H"), None, "hours belong after T");
    assert_eq!(minutes("1H"), None);
}

#[test]
fn many_events_are_read_quickly_and_bounded() {
    let mut events = String::new();
    for n in 0..5000 {
        let day = 1 + n % 28;
        events.push_str(&format!(
            "BEGIN:VEVENT\r\nUID:g-{n}\r\nSUMMARY:Termin {n}\r\nDTSTART;TZID=Europe/Berlin:202611{day:02}T{:02}0000\r\n\
             DURATION:PT30M\r\n{}END:VEVENT\r\n",
            8 + n % 9,
            if n % 50 == 0 { "RRULE:FREQ=DAILY\r\n" } else { "" },
        ));
    }
    let file = calendar(&events);
    let started = Instant::now();
    let found = ics::occurrences(
        &file,
        at(2026, 11, 1, 0, 0),
        at(2026, 12, 1, 0, 0),
        BERLIN,
        5000,
    );
    let took = started.elapsed();
    assert_eq!(found.len(), 5000, "bounded by the limit");
    assert!(took.as_millis() < 3000, "took {took:?}");
    assert!(matches!(found[0].start, When::At(_)));
}

#[test]
fn a_rule_meant_to_overload_the_app_stays_cheap() {
    // Every second since 1900, every minute, and a year-long event every day: bounded and quick.
    let file = calendar(
        "BEGIN:VEVENT\r\nUID:s\r\nSUMMARY:Sekunde\r\nDTSTART:19000101T000000Z\r\nRRULE:FREQ=SECONDLY\r\nEND:VEVENT\r\n\
         BEGIN:VEVENT\r\nUID:m\r\nSUMMARY:Minute\r\nDTSTART:19700101T000000Z\r\nRRULE:FREQ=MINUTELY\r\nEND:VEVENT\r\n\
         BEGIN:VEVENT\r\nUID:y\r\nSUMMARY:Lang\r\nDTSTART;VALUE=DATE:19000101\r\nDURATION:P365D\r\nRRULE:FREQ=DAILY\r\nEND:VEVENT\r\n",
    );
    let started = Instant::now();
    let found = ics::occurrences(
        &file,
        at(2026, 11, 1, 0, 0),
        at(2026, 12, 1, 0, 0),
        BERLIN,
        5000,
    );
    let took = started.elapsed();
    assert!(took.as_millis() < 5000, "took {took:?}");
    assert!(found.len() <= 5000);
}

#[test]
fn old_series_give_the_same_dates_after_walking_ahead() {
    // Every other week on Monday and Wednesday at 09:00 since 2010; every third day since 2000.
    let file = calendar(
        "BEGIN:VEVENT\r\nUID:b\r\nSUMMARY:Chor\r\nDTSTART;TZID=Europe/Berlin:20100104T090000\r\n\
         RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE\r\nEXDATE;TZID=Europe/Berlin:20261116T090000\r\nEND:VEVENT\r\n\
         BEGIN:VEVENT\r\nUID:d\r\nSUMMARY:Gießen\r\nDTSTART;VALUE=DATE:20000101\r\nRRULE:FREQ=DAILY;INTERVAL=3\r\nEND:VEVENT\r\n",
    );
    let choir = ics::occurrences(
        &file,
        at(2026, 11, 1, 0, 0),
        at(2026, 12, 1, 0, 0),
        BERLIN,
        100,
    );
    let starts = |title: &str| -> Vec<String> {
        choir
            .iter()
            .filter(|found| found.title == title)
            .map(|found| found.start.text())
            .collect()
    };
    // 08:00 UTC is 09:00 in Berlin in November; the 16th is excluded.
    assert_eq!(
        starts("Chor"),
        [
            "2026-11-02T08:00:00Z",
            "2026-11-04T08:00:00Z",
            "2026-11-18T08:00:00Z",
            "2026-11-30T08:00:00Z"
        ]
    );
    let watering: Vec<String> = starts("Gießen")
        .into_iter()
        .filter(|day| day.as_str() < "2026-11-15")
        .collect();
    assert_eq!(
        watering,
        [
            "2026-11-01",
            "2026-11-04",
            "2026-11-07",
            "2026-11-10",
            "2026-11-13"
        ]
    );
}
