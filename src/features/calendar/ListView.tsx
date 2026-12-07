// The list (M19-2): the days of the next weeks that have events, each with its events in order.
import { Text } from "@mantine/core";
import type { CSSProperties } from "react";
import classes from "./calendar.module.css";
import { byDay, type CalendarEvent, LIST_DAYS, sameDay } from "./calendarModel";

interface Props {
  from: Date;
  today: Date;
  events: CalendarEvent[];
  language: string;
  time: Intl.DateTimeFormat;
  tint: (event: CalendarEvent) => CSSProperties;
  onOpen: (event: CalendarEvent) => void;
  labels: { today: string; tomorrow: string; allDay: string; empty: string; untitled: string };
}

export function ListView({ from, today, events, language, time, tint, onOpen, labels }: Props) {
  const groups = byDay(events, from, LIST_DAYS);
  const date = new Intl.DateTimeFormat(language, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const dayLabel = (day: Date) =>
    sameDay(day, today)
      ? labels.today
      : sameDay(day, new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1))
        ? labels.tomorrow
        : date.format(day);
  const when = (event: CalendarEvent) => {
    if (event.allDay) return labels.allDay;
    if (event.end.getTime() === event.start.getTime()) return time.format(event.start);
    return `${time.format(event.start)}–${time.format(event.end)}`;
  };
  if (groups.length === 0) return <Text c="var(--bw-text-muted)">{labels.empty}</Text>;
  return (
    <div className={classes.list}>
      {groups.map(({ day, events: todays }) => (
        <section key={day.getTime()} className={classes.listDay} aria-label={date.format(day)}>
          <h2 className={classes.listDayTitle} data-today={sameDay(day, today) || undefined}>
            {dayLabel(day)}
          </h2>
          {todays.map((event) => (
            <button
              key={event.key}
              type="button"
              className={classes.listRow}
              onClick={() => onOpen(event)}
            >
              <span className={classes.listDot} style={tint(event)} aria-hidden />
              <span className={classes.listTime}>{when(event)}</span>
              <span className={classes.listTitle}>{event.title || labels.untitled}</span>
              <span className={classes.listCollection}>{event.collectionTitle}</span>
            </button>
          ))}
        </section>
      ))}
    </div>
  );
}
