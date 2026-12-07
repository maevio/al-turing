// The week (M19-2): a head with the days, a row of whole-day events, then the hours with the timed
// events; overlapping ones stand side by side. A line marks the time now.
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { timeFormatter, useDateFormats } from "../../ui/dateFormat";
import { calendarHourPx } from "../../ui/tokens";
import type { WeekStart } from "../../ui/weekStart";
import classes from "./calendar.module.css";
import { type CalendarEvent, onDay, placeTimed, sameDay, weekDays } from "./calendarModel";
import type { Chip } from "./parts";
import type { DropTarget, Movable } from "./useEventMoves";

/** Pixels per hour (the same token draws the hour lines). */
const HOUR_PX = calendarHourPx;
/** The week opens scrolled to this hour. */
const FIRST_HOUR = 7;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

interface Props {
  anchor: Date;
  weekStart: WeekStart;
  today: Date;
  events: CalendarEvent[];
  language: string;
  chip: Chip;
  tint: (event: CalendarEvent) => CSSProperties;
  movable: (event: CalendarEvent, day: Date) => Movable;
  dropTarget: (day: Date) => DropTarget;
  onOpen: (event: CalendarEvent) => void;
  onNew: (day: Date) => void;
}

export function WeekView({
  anchor,
  weekStart,
  today,
  events,
  language,
  chip,
  tint,
  movable,
  dropTarget,
  onOpen,
  onNew,
}: Props) {
  const days = weekDays(anchor, weekStart);
  const formats = useDateFormats();
  const scroller = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    scroller.current?.scrollTo({ top: FIRST_HOUR * HOUR_PX });
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const head = new Intl.DateTimeFormat(language, { weekday: "short", day: "numeric" });
  const hour = timeFormatter(language, formats.time, { hour: "2-digit", minute: "2-digit" });
  return (
    <div className={classes.weekView}>
      <div className={classes.weekHead}>
        <span />
        {days.map((day) => (
          <div
            key={day.getTime()}
            className={classes.weekHeadDay}
            data-today={sameDay(day, today) || undefined}
          >
            {head.format(day)}
          </div>
        ))}
      </div>
      <div className={classes.allDayRow}>
        <span />
        {days.map((day) => (
          <div key={day.getTime()} className={classes.allDayCell} {...dropTarget(day)}>
            {events
              .filter((event) => event.allDay && onDay(event, day))
              .map((event) => chip(event, false, day))}
          </div>
        ))}
      </div>
      <div ref={scroller} className={classes.timeScroller}>
        <div className={classes.timeGrid} style={{ height: 24 * HOUR_PX }}>
          <div className={classes.hours}>
            {HOURS.map((at) => (
              <span key={at} className={classes.hourLabel} style={{ top: at * HOUR_PX }}>
                {at > 0 ? hour.format(new Date(2000, 0, 1, at)) : ""}
              </span>
            ))}
          </div>
          {days.map((day) => (
            // biome-ignore lint/a11y/noStaticElementInteractions: a double click is a shortcut; "Neuer Termin" is the way for everyone.
            <div
              key={day.getTime()}
              className={classes.dayColumn}
              onDoubleClick={() => onNew(day)}
              {...dropTarget(day)}
            >
              {placeTimed(events, day).map((placement) => (
                <button
                  key={placement.event.key}
                  type="button"
                  className={classes.timed}
                  style={{
                    ...tint(placement.event),
                    top: (placement.top / 60) * HOUR_PX,
                    height: Math.max(18, (placement.height / 60) * HOUR_PX - 2),
                    left: `${(placement.column / placement.columns) * 100}%`,
                    width: `${100 / placement.columns}%`,
                  }}
                  title={`${placement.event.title} · ${placement.event.collectionTitle}`}
                  data-external={placement.event.external ? true : undefined}
                  {...movable(placement.event, day)}
                  onClick={(click) => {
                    click.stopPropagation();
                    onOpen(placement.event);
                  }}
                >
                  <span className={classes.chipTime}>{hour.format(placement.event.start)}</span>
                  <span className={classes.chipTitle}>{placement.event.title}</span>
                </button>
              ))}
              {sameDay(day, today) && (
                <span
                  className={classes.nowLine}
                  style={{ top: ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR_PX }}
                  aria-hidden
                />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
