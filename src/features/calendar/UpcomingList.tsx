// "Anstehend" (M19-4): the next events, grouped by day (today, tomorrow, then the weekday), each with
// its time and the color of its collection. A click opens the event's page.
import { useI18n } from "../../i18n/I18nProvider";
import { timeFormatter, useDateFormats } from "../../ui/dateFormat";
import classes from "./calendar.module.css";
import { type CalendarEvent, sameDay, startOfDay } from "./calendarModel";
import { collectionColor, tinted } from "./parts";

interface Props {
  groups: { day: Date; events: CalendarEvent[] }[];
  ownId: string | null;
  /** At most this many events; the rest are counted. */
  limit: number;
  days: number;
  onOpen: (event: CalendarEvent) => void;
  onShowAll: () => void;
}

export function UpcomingList({ groups, ownId, limit, days, onOpen, onShowAll }: Props) {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const today = startOfDay(new Date());
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const weekday = new Intl.DateTimeFormat(language, {
    weekday: "long",
    day: "numeric",
    month: "short",
  });
  const time = timeFormatter(language, formats.time, { hour: "2-digit", minute: "2-digit" });
  const dayLabel = (day: Date) =>
    sameDay(day, today)
      ? t("calendar.today")
      : sameDay(day, tomorrow)
        ? t("calendar.tomorrow")
        : weekday.format(day);
  const when = (event: CalendarEvent, day: Date) =>
    event.allDay
      ? t("calendar.allDay")
      : sameDay(event.start, day)
        ? time.format(event.start)
        : t("calendar.ongoing");

  const total = groups.reduce((sum, group) => sum + group.events.length, 0);
  if (total === 0) {
    return <p className={classes.upcomingEmpty}>{t("calendar.upcomingEmpty", { days })}</p>;
  }
  let left = limit;
  const shown = groups.flatMap((group) => {
    if (left <= 0) return [];
    const events = group.events.slice(0, left);
    left -= events.length;
    return [{ day: group.day, events }];
  });
  return (
    <div className={classes.upcoming}>
      {shown.map(({ day, events }) => (
        <section key={day.getTime()} aria-label={dayLabel(day)}>
          <div className={classes.upcomingDay} aria-hidden>
            {dayLabel(day)}
          </div>
          {events.map((event) => (
            <button
              key={event.key}
              type="button"
              className={classes.upcomingRow}
              title={`${event.title || t("editor.titlePlaceholder")} · ${event.collectionTitle}`}
              onClick={() => onOpen(event)}
            >
              <span
                className={classes.listDot}
                style={tinted(collectionColor(event.collectionId, ownId))}
                aria-hidden
              />
              <span className={classes.upcomingTime}>{when(event, day)}</span>
              <span className={classes.upcomingTitle}>
                {event.title || t("editor.titlePlaceholder")}
              </span>
            </button>
          ))}
        </section>
      ))}
      {total > limit && (
        <button type="button" className={classes.upcomingMore} onClick={onShowAll}>
          {t("calendar.upcomingMore", { count: total - limit })}
        </button>
      )}
    </div>
  );
}
