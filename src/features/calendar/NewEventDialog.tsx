// A new own event (M19-2): title, whole day or times, place. Stored like a date typed into a table
// (moments keep their offset and time zone, G6).
import { Button, Group, Modal, Stack, Switch, Text, TextInput } from "@mantine/core";
import { type FormEvent, useEffect, useState } from "react";
import type { CellValue } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { momentOf } from "../collections/cellValues";

const pad = (value: number) => String(value).padStart(2, "0");
const dayText = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

interface Props {
  /** The day to start on; null while closed. */
  day: Date | null;
  onClose: () => void;
  onCreate: (event: {
    title: string;
    time: Extract<CellValue, { t: "date" }>;
    place: string;
  }) => Promise<void>;
}

export function NewEventDialog({ day, onClose, onCreate }: Props) {
  const { t } = useI18n();
  const [title, setTitle] = useState("");
  const [allDay, setAllDay] = useState(false);
  const [startDay, setStartDay] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endDay, setEndDay] = useState("");
  const [endTime, setEndTime] = useState("10:00");
  const [place, setPlace] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!day) return;
    setTitle("");
    setAllDay(false);
    setStartDay(dayText(day));
    setEndDay(dayText(day));
    setStartTime("09:00");
    setEndTime("10:00");
    setPlace("");
    setProblem(null);
  }, [day]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || saving) return;
    let time: Extract<CellValue, { t: "date" }>;
    if (allDay) {
      if (endDay < startDay) return setProblem(t("calendar.form.endBeforeStart"));
      time = { t: "date", start: startDay, ...(endDay !== startDay ? { end: endDay } : {}) };
    } else {
      const start = `${startDay}T${startTime}`;
      const end = `${endDay}T${endTime}`;
      if (end < start) return setProblem(t("calendar.form.endBeforeStart"));
      const offset = (local: string) => -new Date(local).getTimezoneOffset();
      time = {
        t: "date",
        start: momentOf(start, offset(start)),
        end: momentOf(end, offset(end)),
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
    }
    setSaving(true);
    setProblem(null);
    try {
      await onCreate({ title: title.trim(), time, place });
      onClose();
    } catch (error) {
      setProblem(
        t("calendar.createFailed", {
          message: String((error as { message?: unknown })?.message ?? error),
        }),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal opened={day !== null} onClose={onClose} title={t("calendar.newEvent")} size="md">
      <form onSubmit={(event) => void submit(event)}>
        <Stack gap="sm">
          <TextInput
            data-autofocus
            label={t("calendar.form.title")}
            value={title}
            onChange={(event) => setTitle(event.currentTarget.value)}
            required
          />
          <Switch
            label={t("calendar.form.allDay")}
            checked={allDay}
            onChange={(event) => setAllDay(event.currentTarget.checked)}
          />
          <Group grow align="flex-end">
            <TextInput
              type="date"
              label={t("calendar.form.start")}
              value={startDay}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setStartDay(value);
                if (endDay < value) setEndDay(value);
              }}
              required
            />
            {!allDay && (
              <TextInput
                type="time"
                aria-label={t("calendar.form.startTime")}
                value={startTime}
                onChange={(event) => setStartTime(event.currentTarget.value)}
                required
              />
            )}
          </Group>
          <Group grow align="flex-end">
            <TextInput
              type="date"
              label={t("calendar.form.end")}
              value={endDay}
              onChange={(event) => setEndDay(event.currentTarget.value)}
              required
            />
            {!allDay && (
              <TextInput
                type="time"
                aria-label={t("calendar.form.endTime")}
                value={endTime}
                onChange={(event) => setEndTime(event.currentTarget.value)}
                required
              />
            )}
          </Group>
          <TextInput
            label={t("calendar.form.place")}
            value={place}
            onChange={(event) => setPlace(event.currentTarget.value)}
          />
          {problem && (
            <Text size="sm" role="alert" c="var(--bw-danger)">
              {problem}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              {t("calendar.form.cancel")}
            </Button>
            <Button type="submit" loading={saving} disabled={!title.trim()}>
              {t("calendar.form.create")}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
