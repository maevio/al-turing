// Today on a card of the start page (D-141): the weekday, the date, and this month as a grid of dots
// from the chosen first day of the week, the days gone fainter and today's in the accent. A click
// opens the calendar.
import { useI18n } from "../i18n/I18nProvider";
import { dayKey } from "../ui/dateFormat";
import { useWeekStart } from "../ui/weekStart";
import classes from "./HomeView.module.css";
import { monthDots } from "./homeParts";

export function DateCard({ now, onOpen }: { now: Date; onOpen: () => void }) {
  const { t, language } = useI18n();
  const weekStart = useWeekStart();
  const weekday = new Intl.DateTimeFormat(language, { weekday: "long" }).format(now);
  const date = new Intl.DateTimeFormat(language, { day: "numeric", month: "long" }).format(now);
  const full = new Intl.DateTimeFormat(language, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(now);
  const { cells, today } = monthDots(now, weekStart);

  return (
    <button
      type="button"
      className={classes.dateCard}
      aria-label={t("home.dateCard", { date: full })}
      onClick={onOpen}
    >
      <time className={classes.dateText} dateTime={dayKey(now)}>
        <span className={classes.weekday}>{weekday}</span>
        <span className={classes.date}>{date}</span>
      </time>
      <span className={classes.dots} aria-hidden>
        {cells.map((day) =>
          day < 1 ? (
            <span key={day} />
          ) : (
            <span
              key={day}
              className={classes.dot}
              data-when={day < today ? "past" : day === today ? "today" : "later"}
            />
          ),
        )}
      </span>
    </button>
  );
}
