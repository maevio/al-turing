// Setting the schedule of a template (TPL-04, D-112): daily, on chosen days of the week or on a day
// of the month; for page templates also where the new pages go. Records go into the template's
// collection. The dialog shows the next day something will be made.
import {
  Button,
  Chip,
  Group,
  Modal,
  NumberInput,
  SegmentedControl,
  Select,
  Stack,
  Text,
} from "@mantine/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import type { Language } from "../../i18n/messages";
import { isoWeekOrder, useWeekStart } from "../../ui/weekStart";
import type { Repeat, Schedule, ScheduleSettings } from "../workspace/schedules";
import type { TreeNode } from "../workspace/tree";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { dayKey } from "./dailyNote";
import { LOCALES } from "./placeholders";
import { isoWeekday, MAX_CATCH_UP, nextDay, parseDay } from "./schedule";

// The choice "at the top of the tree" in the list of places; never a page id.
const TOP = "top";
const WEEK = [1, 2, 3, 4, 5, 6, 7];

/** Short names of the days of the week in the interface's language, by ISO number (Monday first). */
function weekdayNames(language: Language): string[] {
  const format = new Intl.DateTimeFormat(LOCALES[language], { weekday: "short" });
  // 1 January 2024 was a Monday.
  return WEEK.map((day) => format.format(new Date(2024, 0, day)));
}

/** A short description of a schedule, e.g. "Weekly: Mon, Thu", from the first day of the week. */
export function useScheduleText(): (schedule: ScheduleSettings) => string {
  const { t, language } = useI18n();
  const names = weekdayNames(language);
  const order = isoWeekOrder(useWeekStart());
  return (schedule) => {
    if (schedule.repeat === "day") return t("schedules.daily");
    if (schedule.repeat === "month") {
      return t("schedules.monthlyOn", { day: String(schedule.monthDay) });
    }
    const days = order
      .filter((day) => schedule.weekdays.includes(day))
      .map((day) => names[day - 1])
      .join(", ");
    return t("schedules.weeklyOn", { days });
  };
}

/** Every page of the tree with its path, for the choice of where new pages go. */
function places(roots: TreeNode[], untitled: string): { value: string; label: string }[] {
  const result: { value: string; label: string }[] = [];
  const walk = (nodes: TreeNode[], path: string) => {
    for (const node of nodes) {
      const label = path + (node.page.title || untitled);
      result.push({ value: node.page.id, label });
      walk(node.children, `${label} / `);
    }
  };
  walk(roots, "");
  return result;
}

interface Props {
  opened: boolean;
  onClose: () => void;
  templateId: string;
  templateName: string;
  /** Pages: the dialog asks where they go. Records: into this collection. */
  target: { kind: "page" } | { kind: "record"; collectionId: string };
}

interface Draft {
  repeat: Repeat;
  weekdays: number[];
  monthDay: number;
  parentId: string | null;
}

function draftOf(existing: Schedule | undefined, today: string): Draft {
  const date = parseDay(today);
  return {
    repeat: existing?.repeat ?? "week",
    weekdays: existing?.weekdays.length ? existing.weekdays : [isoWeekday(date)],
    monthDay: existing?.monthDay ?? date.getDate(),
    parentId: existing?.target.kind === "page" ? existing.target.parentId : null,
  };
}

export function ScheduleDialog({ opened, onClose, templateId, templateName, target }: Props) {
  const { t, language } = useI18n();
  const workspace = useWorkspace();
  const existing = workspace.schedules.find((schedule) => schedule.templateId === templateId);
  const today = dayKey(new Date());
  const [draft, setDraft] = useState<Draft>(() => draftOf(existing, today));

  // biome-ignore lint/correctness/useExhaustiveDependencies: a fresh draft each time it opens.
  useEffect(() => {
    if (opened) setDraft(draftOf(existing, today));
  }, [opened]);

  const settings: ScheduleSettings = {
    repeat: draft.repeat,
    weekdays: draft.weekdays,
    monthDay: draft.monthDay,
    target:
      target.kind === "page"
        ? { kind: "page", parentId: draft.parentId }
        : { kind: "record", collectionId: target.collectionId },
  };
  const valid = draft.repeat !== "week" || draft.weekdays.length > 0;
  const next = valid ? nextDay({ ...settings, lastDone: existing?.lastDone ?? null }, today) : null;
  const nextText = !next
    ? t("schedules.noNext")
    : next === today
      ? t("schedules.nextToday")
      : t("schedules.next", {
          date: new Intl.DateTimeFormat(LOCALES[language], {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          }).format(parseDay(next)),
        });

  const save = () => {
    workspace.setSchedule(templateId, settings, today);
    onClose();
  };
  const remove = () => {
    workspace.setSchedule(templateId, null, today);
    onClose();
  };
  const names = weekdayNames(language);
  const order = isoWeekOrder(useWeekStart());

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t("schedules.title", { name: templateName })}
      size="md"
    >
      <Stack gap="md">
        <Text size="sm" c="var(--bw-text-muted)">
          {target.kind === "page" ? t("schedules.hintPages") : t("schedules.hintRecords")}
        </Text>
        <SegmentedControl
          aria-label={t("schedules.repeat")}
          value={draft.repeat}
          onChange={(value) => setDraft((current) => ({ ...current, repeat: value as Repeat }))}
          data={[
            { value: "day", label: t("schedules.daily") },
            { value: "week", label: t("schedules.weekly") },
            { value: "month", label: t("schedules.monthly") },
          ]}
        />
        {draft.repeat === "week" && (
          <Chip.Group
            multiple
            value={draft.weekdays.map(String)}
            onChange={(values) =>
              setDraft((current) => ({
                ...current,
                weekdays: values.map(Number).sort((a, b) => a - b),
              }))
            }
          >
            <Group gap="xs" role="group" aria-label={t("schedules.weekdays")}>
              {order.map((day) => (
                <Chip key={day} value={String(day)} size="xs">
                  {names[day - 1]}
                </Chip>
              ))}
            </Group>
          </Chip.Group>
        )}
        {draft.repeat === "month" && (
          <NumberInput
            label={t("schedules.monthDay")}
            description={t("schedules.monthDayHint")}
            min={1}
            max={31}
            clampBehavior="strict"
            allowDecimal={false}
            value={draft.monthDay}
            onChange={(value) =>
              setDraft((current) => ({
                ...current,
                monthDay: typeof value === "number" ? value : current.monthDay,
              }))
            }
            w={160}
          />
        )}
        {target.kind === "page" && (
          <Select
            label={t("schedules.parent")}
            searchable
            allowDeselect={false}
            value={draft.parentId ?? TOP}
            data={[
              { value: TOP, label: t("schedules.top") },
              ...places(workspace.roots, t("templates.untitled")),
            ]}
            onChange={(value) =>
              setDraft((current) => ({
                ...current,
                parentId: value && value !== TOP ? value : null,
              }))
            }
          />
        )}
        <Text size="sm" aria-live="polite">
          {nextText}
        </Text>
        <Text size="xs" c="var(--bw-text-muted)">
          {t("schedules.catchUp", { max: String(MAX_CATCH_UP) })}
        </Text>
        <Group justify="space-between">
          {existing ? (
            <Button variant="subtle" color="red" onClick={remove}>
              {t("schedules.remove")}
            </Button>
          ) : (
            <span />
          )}
          <Group gap="xs">
            <Button variant="default" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button onClick={save} disabled={!valid}>
              {t("schedules.save")}
            </Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}
