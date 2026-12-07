//! Calendars from outside (M19-5, D-93), DS-T39: the app reads a calendar file into a copy of its
//! own, written atomically; the original is never changed; reading again takes the original anew;
//! a broken copy or a file that is no calendar never disturbs the rest.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use chrono::{TimeZone, Utc};
use chrono_tz::Tz;
use notiz_core::calendar_sources::{self, CalendarSource};
use notiz_core::settings::Settings;

fn file(events: &str, header: &str) -> String {
    format!("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n{header}{events}END:VCALENDAR\r\n")
}

fn event(uid: &str, day: &str, title: &str) -> String {
    format!(
        "BEGIN:VEVENT\r\nUID:{uid}\r\nDTSTART;VALUE=DATE:{day}\r\nSUMMARY:{title}\r\nEND:VEVENT\r\n"
    )
}

fn november() -> (chrono::DateTime<Utc>, chrono::DateTime<Utc>) {
    (
        Utc.with_ymd_and_hms(2026, 11, 1, 0, 0, 0).single().unwrap(),
        Utc.with_ymd_and_hms(2026, 12, 1, 0, 0, 0).single().unwrap(),
    )
}

#[test]
fn ds_t39_a_calendar_file_becomes_a_copy_and_the_original_stays_as_it_was() {
    let dir = tempfile::tempdir().unwrap();
    let copies = dir.path().join("calendars");
    let original = dir.path().join("Feiertage Bayern.ics");
    let text = file(&event("h1", "20261101", "Allerheiligen"), "");
    std::fs::write(&original, &text).unwrap();
    let before = std::fs::metadata(&original).unwrap().modified().unwrap();

    let mut source = calendar_sources::add_file(&copies, &original).unwrap();
    assert_eq!(source.name, "Feiertage Bayern", "named after the file");
    assert_eq!(std::fs::read_to_string(&original).unwrap(), text);
    assert_eq!(
        std::fs::metadata(&original).unwrap().modified().unwrap(),
        before
    );
    let leftovers: Vec<_> = std::fs::read_dir(&copies)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(
        leftovers,
        [format!("{}.ics", source.id)],
        "one copy, no temporary files"
    );

    // The copy keeps showing when the original is gone.
    std::fs::remove_file(&original).unwrap();
    let (from, to) = november();
    let shown = calendar_sources::events(
        &copies,
        std::slice::from_ref(&source),
        from,
        to,
        Tz::Europe__Berlin,
    );
    assert_eq!(shown.len(), 1);
    assert_eq!(
        (shown[0].title.as_str(), shown[0].start.as_str()),
        ("Allerheiligen", "2026-11-01")
    );
    assert_eq!(shown[0].source_name, "Feiertage Bayern");
    // Reading again needs the original; until then the copy stays.
    assert!(calendar_sources::read_again(&copies, &mut source).is_err());
    assert_eq!(
        calendar_sources::events(&copies, std::slice::from_ref(&source), from, to, Tz::UTC).len(),
        1
    );

    // Reading again takes the changed original.
    let changed = file(
        &format!(
            "{}{}",
            event("h1", "20261101", "Allerheiligen"),
            event("h2", "20261118", "Buß- und Bettag")
        ),
        "",
    );
    std::fs::write(&original, &changed).unwrap();
    calendar_sources::read_again(&copies, &mut source).unwrap();
    let titles: Vec<_> =
        calendar_sources::events(&copies, std::slice::from_ref(&source), from, to, Tz::UTC)
            .into_iter()
            .map(|found| found.title)
            .collect();
    assert_eq!(titles, ["Allerheiligen", "Buß- und Bettag"]);
    assert_eq!(std::fs::read_to_string(&original).unwrap(), changed);

    calendar_sources::remove_copy(&copies, &source.id).unwrap();
    calendar_sources::remove_copy(&copies, &source.id).unwrap();
    assert!(calendar_sources::events(&copies, &[source], from, to, Tz::UTC).is_empty());
}

#[test]
fn only_calendar_files_are_taken_and_named_as_they_name_themselves() {
    let dir = tempfile::tempdir().unwrap();
    let copies = dir.path().join("calendars");
    let notes = dir.path().join("notizen.txt");
    std::fs::write(&notes, "Einkaufen: Milch").unwrap();
    assert!(calendar_sources::add_file(&copies, &notes).is_err());
    assert!(calendar_sources::add_file(&copies, &dir.path().join("fehlt.ics")).is_err());
    assert!(!copies.exists() || std::fs::read_dir(&copies).unwrap().next().is_none());

    let named = dir.path().join("basic.ics");
    std::fs::write(
        &named,
        file(
            &event("a", "20261105", "Lauf"),
            "X-WR-CALNAME:Sportverein\\, Abteilung Lauf\r\n",
        ),
    )
    .unwrap();
    assert_eq!(
        calendar_sources::add_file(&copies, &named).unwrap().name,
        "Sportverein, Abteilung Lauf"
    );
}

#[test]
fn several_calendars_show_together_and_a_broken_copy_shows_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let copies = dir.path().join("calendars");
    let write = |name: &str, text: String| {
        let path = dir.path().join(name);
        std::fs::write(&path, text).unwrap();
        calendar_sources::add_file(&copies, &path).unwrap()
    };
    let school = write(
        "schule.ics",
        file(&event("s", "20261110", "Elternabend"), ""),
    );
    let club = write("verein.ics", file(&event("v", "20261103", "Training"), ""));
    let broken = CalendarSource {
        id: "kaputt".into(),
        name: "Kaputt".into(),
        original: None,
        read_at: 0,
    };
    std::fs::write(copies.join("kaputt.ics"), "\u{0}\u{1}keine Termine").unwrap();
    let (from, to) = november();
    let shown = calendar_sources::events(&copies, &[school, club, broken], from, to, Tz::UTC);
    assert_eq!(
        shown
            .iter()
            .map(|found| found.title.as_str())
            .collect::<Vec<_>>(),
        ["Training", "Elternabend"]
    );
}

#[test]
fn the_calendars_are_a_setting_of_this_device() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("settings.json");
    let mut settings = Settings::default();
    settings.calendars.push(CalendarSource {
        id: "c1".into(),
        name: "Feiertage".into(),
        original: Some(dir.path().join("feiertage.ics")),
        read_at: 1_700_000_000_000,
    });
    settings.save(&path).unwrap();
    assert_eq!(Settings::load(&path).unwrap(), settings);
    // Settings written before calendars existed still load.
    std::fs::write(&path, r#"{"welcomeDone":true}"#).unwrap();
    assert!(Settings::load(&path).unwrap().calendars.is_empty());
}

#[test]
fn an_id_that_points_outside_the_calendars_folder_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let copies = dir.path().join("calendars");
    std::fs::create_dir_all(&copies).unwrap();
    let outside = dir.path().join("wichtig.ics");
    std::fs::write(&outside, "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n").unwrap();
    for id in ["../wichtig", "..\\wichtig", "a/b", "", "x.y"] {
        assert!(
            calendar_sources::remove_copy(&copies, id).is_err(),
            "{id:?}"
        );
    }
    assert!(outside.exists(), "nothing outside the folder was touched");
    let sneaky = CalendarSource {
        id: "../wichtig".into(),
        name: "x".into(),
        original: None,
        read_at: 0,
    };
    let (from, to) = november();
    assert!(calendar_sources::events(&copies, &[sneaky], from, to, Tz::UTC).is_empty());
}
