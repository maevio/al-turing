// The head of a calendar (M19-2, M19-3): the time shown as a title, "Heute", back and forth, and the
// choice of month, week or list; the caller adds its own buttons. Shared by the calendar of the whole
// workspace and the calendar view of a collection.
import { ActionIcon, Button, Group, SegmentedControl, Tooltip } from "@mantine/core";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { useWeekStart } from "../../ui/weekStart";
import classes from "./calendar.module.css";
import { type CalendarMode, startOfDay, step, windowOf } from "./calendarModel";

const MODE_LABELS = {
  month: "calendar.month",
  week: "calendar.week",
  list: "calendar.list",
} as const;

export const isMode = (value: unknown): value is CalendarMode =>
  value === "month" || value === "week" || value === "list";

interface Props {
  mode: CalendarMode;
  modes: readonly CalendarMode[];
  anchor: Date;
  onAnchor: (anchor: Date) => void;
  onMode: (mode: CalendarMode) => void;
  /** The calendar of the workspace is a page of its own; in a collection, its title is the page's. */
  heading: "h1" | "h2";
  children?: ReactNode;
}

export function CalendarHeader({
  mode,
  modes,
  anchor,
  onAnchor,
  onMode,
  heading,
  children,
}: Props) {
  const { t, language } = useI18n();
  const { from, to } = windowOf(mode, anchor, useWeekStart());
  const title =
    mode === "month"
      ? new Intl.DateTimeFormat(language, { month: "long", year: "numeric" }).format(anchor)
      : mode === "week"
        ? new Intl.DateTimeFormat(language, {
            day: "numeric",
            month: "long",
            year: "numeric",
          }).formatRange(from, new Date(to.getTime() - 1))
        : t("calendar.listTitle", {
            date: new Intl.DateTimeFormat(language, { day: "numeric", month: "long" }).format(from),
          });
  const Title = heading;
  return (
    <header className={classes.header}>
      <Title className={classes.title} data-level={heading}>
        {title}
      </Title>
      {/* In a narrow window the controls go to a second line instead of pushing the page wider. */}
      <Group gap="xs">
        <Button
          variant="default"
          size="compact-sm"
          onClick={() => onAnchor(startOfDay(new Date()))}
        >
          {t("calendar.today")}
        </Button>
        <Tooltip label={t("calendar.previous")}>
          <ActionIcon
            variant="subtle"
            aria-label={t("calendar.previous")}
            onClick={() => onAnchor(step(mode, anchor, -1))}
          >
            <ChevronLeft size={18} />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={t("calendar.next")}>
          <ActionIcon
            variant="subtle"
            aria-label={t("calendar.next")}
            onClick={() => onAnchor(step(mode, anchor, 1))}
          >
            <ChevronRight size={18} />
          </ActionIcon>
        </Tooltip>
        <SegmentedControl
          size="xs"
          aria-label={t("calendar.mode")}
          value={mode}
          onChange={(value) => isMode(value) && onMode(value)}
          data={modes.map((value) => ({ value, label: t(MODE_LABELS[value]) }))}
        />
        {children}
      </Group>
    </header>
  );
}
