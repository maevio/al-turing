// The month (M19-2): six weeks from the first day of a week (D-134) as a table; each day shows its first events and how many
// more there are. A double click on a day starts a new event there.
import type { WeekStart } from "../../ui/weekStart";
import classes from "./calendar.module.css";
import { byStart, type CalendarEvent, monthGrid, onDay, sameDay } from "./calendarModel";
import type { Chip } from "./parts";
import type { DropTarget } from "./useEventMoves";

/** Events a day shows before "+n more". */
const MONTH_EVENTS = 3;
const WEEKS = [0, 1, 2, 3, 4, 5];

interface Props {
  anchor: Date;
  weekStart: WeekStart;
  today: Date;
  events: CalendarEvent[];
  language: string;
  chip: Chip;
  dropTarget: (day: Date) => DropTarget;
  moreLabel: (count: number) => string;
  onNew: (day: Date) => void;
}

export function MonthView({
  anchor,
  weekStart,
  today,
  events,
  language,
  chip,
  dropTarget,
  moreLabel,
  onNew,
}: Props) {
  const days = monthGrid(anchor, weekStart);
  const weekday = new Intl.DateTimeFormat(language, { weekday: "short" });
  const label = new Intl.DateTimeFormat(language, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return (
    <table className={classes.month}>
      <thead>
        <tr>
          {days.slice(0, 7).map((day) => (
            <th key={day.getTime()} scope="col" className={classes.weekday}>
              {weekday.format(day)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {WEEKS.map((week) => (
          <tr key={week}>
            {days.slice(week * 7, week * 7 + 7).map((day) => {
              const todays = events.filter((event) => onDay(event, day)).sort(byStart);
              return (
                <td
                  key={day.getTime()}
                  aria-label={label.format(day)}
                  className={classes.day}
                  data-outside={day.getMonth() !== anchor.getMonth() || undefined}
                  data-today={sameDay(day, today) || undefined}
                  onDoubleClick={() => onNew(day)}
                  {...dropTarget(day)}
                >
                  <div className={classes.dayInner}>
                    <span className={classes.dayNumber}>{day.getDate()}</span>
                    {todays.slice(0, MONTH_EVENTS).map((event) => chip(event, true, day))}
                    {todays.length > MONTH_EVENTS && (
                      <span className={classes.more}>
                        {moreLabel(todays.length - MONTH_EVENTS)}
                      </span>
                    )}
                  </div>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
