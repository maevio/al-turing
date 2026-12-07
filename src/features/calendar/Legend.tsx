// The calendars shown (M19-2, M19-5): one entry per collection with dates and per calendar file, each
// switched on and off with a click. A calendar file has a menu to read it again or to remove it from
// the app (after asking; the file itself stays untouched).
import { ActionIcon, Button, Group, Menu, Modal, Stack, Text } from "@mantine/core";
import { MoreHorizontal } from "lucide-react";
import { useState } from "react";
import { type CalendarSource, readCalendarAgain, removeCalendar } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./calendar.module.css";
import { messageOf, tinted } from "./parts";

export interface LegendEntry {
  key: string;
  name: string;
  /** Set for a calendar file. */
  source?: CalendarSource;
}

interface Props {
  entries: LegendEntry[];
  hidden: string[];
  colorOf: (key: string) => string;
  onToggle: (key: string) => void;
  /** After a calendar was read again or removed. */
  onChanged: (removedKey?: string) => void;
  onProblem: (text: string) => void;
}

export function Legend({ entries, hidden, colorOf, onToggle, onChanged, onProblem }: Props) {
  const { t } = useI18n();
  const [removing, setRemoving] = useState<LegendEntry | null>(null);
  const readAgain = (source: CalendarSource) =>
    readCalendarAgain(source.id).then(
      () => onChanged(),
      (error: unknown) =>
        onProblem(t("calendar.readAgainFailed", { name: source.name, message: messageOf(error) })),
    );
  const remove = (entry: LegendEntry) => {
    if (!entry.source) return;
    setRemoving(null);
    removeCalendar(entry.source.id).then(
      () => onChanged(entry.key),
      (error: unknown) =>
        onProblem(t("calendar.removeFailed", { name: entry.name, message: messageOf(error) })),
    );
  };
  if (entries.length === 0) return null;
  return (
    <>
      <Group gap="xs" className={classes.legend} role="group" aria-label={t("calendar.shown")}>
        {entries.map((entry) => (
          <span key={entry.key} className={classes.legendEntry}>
            <button
              type="button"
              className={classes.legendItem}
              aria-pressed={!hidden.includes(entry.key)}
              onClick={() => onToggle(entry.key)}
            >
              <span className={classes.legendDot} style={tinted(colorOf(entry.key))} aria-hidden />
              {entry.name}
            </button>
            {entry.source && (
              <Menu position="bottom-start" withinPortal>
                <Menu.Target>
                  <ActionIcon
                    variant="subtle"
                    size="sm"
                    aria-label={t("calendar.sourceMenu", { name: entry.name })}
                  >
                    <MoreHorizontal size={14} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item
                    disabled={!entry.source.original}
                    onClick={() => entry.source && void readAgain(entry.source)}
                  >
                    {t("calendar.readAgain")}
                  </Menu.Item>
                  <Menu.Item color="red" onClick={() => setRemoving(entry)}>
                    {t("calendar.remove")}
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            )}
          </span>
        ))}
      </Group>
      <Modal
        opened={removing !== null}
        onClose={() => setRemoving(null)}
        title={t("calendar.removeTitle", { name: removing?.name ?? "" })}
        size="md"
      >
        <Stack gap="sm">
          <Text>{t("calendar.removeText")}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setRemoving(null)}>
              {t("calendar.form.cancel")}
            </Button>
            <Button color="red" onClick={() => removing && remove(removing)}>
              {t("calendar.removeConfirm")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
