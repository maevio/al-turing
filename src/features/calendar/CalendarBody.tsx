// The events of a calendar as a month, a week or a list, each event drawn the same way (a chip that
// opens its record and can be moved). Shared by the workspace calendar and collection views.
import type { CSSProperties } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { timeFormatter, useDateFormats } from "../../ui/dateFormat";
import { useWeekStart } from "../../ui/weekStart";
import classes from "./calendar.module.css";
import { type CalendarEvent, type CalendarMode, LIST_DAYS, windowOf } from "./calendarModel";
import { ListView } from "./ListView";
import { MonthView } from "./MonthView";
import type { Chip } from "./parts";
import type { DropTarget, Movable } from "./useEventMoves";
import { WeekView } from "./WeekView";

interface Props {
  mode: CalendarMode;
  anchor: Date;
  events: CalendarEvent[];
  tint: (event: CalendarEvent) => CSSProperties;
  movable: (event: CalendarEvent, day: Date) => Movable;
  dropTarget: (day: Date) => DropTarget;
  onOpen: (event: CalendarEvent) => void;
  onNew: (day: Date) => void;
}

export function CalendarBody({
  mode,
  anchor,
  events,
  tint,
  movable,
  dropTarget,
  onOpen,
  onNew,
}: Props) {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const weekStart = useWeekStart();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const time = timeFormatter(language, formats.time, { hour: "2-digit", minute: "2-digit" });
  const untitled = t("editor.titlePlaceholder");
  const chip: Chip = (event, withTime, day) => (
    <button
      key={event.key}
      type="button"
      className={classes.chip}
      style={tint(event)}
      title={`${event.title || untitled} · ${event.collectionTitle}`}
      data-external={event.external ? true : undefined}
      {...movable(event, day)}
      onClick={(click) => {
        click.stopPropagation();
        onOpen(event);
      }}
    >
      {withTime && !event.allDay && (
        <span className={classes.chipTime}>{time.format(event.start)}</span>
      )}
      <span className={classes.chipTitle}>{event.title || untitled}</span>
    </button>
  );
  if (mode === "month") {
    return (
      <MonthView
        anchor={anchor}
        weekStart={weekStart}
        today={today}
        events={events}
        language={language}
        chip={chip}
        dropTarget={dropTarget}
        moreLabel={(count) => t("calendar.more", { count })}
        onNew={onNew}
      />
    );
  }
  if (mode === "week") {
    return (
      <WeekView
        anchor={anchor}
        weekStart={weekStart}
        today={today}
        events={events}
        language={language}
        chip={chip}
        tint={tint}
        movable={movable}
        dropTarget={dropTarget}
        onOpen={onOpen}
        onNew={onNew}
      />
    );
  }
  return (
    <ListView
      from={windowOf("list", anchor, weekStart).from}
      today={today}
      events={events}
      language={language}
      time={time}
      tint={tint}
      onOpen={onOpen}
      labels={{
        today: t("calendar.today"),
        tomorrow: t("calendar.tomorrow"),
        allDay: t("calendar.allDay"),
        empty: t("calendar.empty", { days: LIST_DAYS }),
        untitled,
      }}
    />
  );
}
