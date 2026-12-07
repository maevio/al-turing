// An event from a calendar file (M19-5): it cannot be changed here, so a click shows what it is –
// title, time, place and the calendar it comes from.
import { Button, Group, Modal, Stack, Text } from "@mantine/core";
import { useI18n } from "../../i18n/I18nProvider";
import { formatMomentLong, timeFormatter, useDateFormats } from "../../ui/dateFormat";
import { addDays, type CalendarEvent, sameDay } from "./calendarModel";

export function ExternalEventDialog({
  event,
  onClose,
}: {
  event: CalendarEvent | null;
  onClose: () => void;
}) {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const day = new Intl.DateTimeFormat(language, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const moment = { format: (at: Date) => formatMomentLong(at, language, formats.time) };
  const time = timeFormatter(language, formats.time);
  const when = (shown: CalendarEvent) => {
    if (shown.allDay) {
      const last = addDays(shown.end, -1);
      return sameDay(last, shown.start)
        ? day.format(shown.start)
        : `${day.format(shown.start)} – ${day.format(last)}`;
    }
    if (shown.end.getTime() === shown.start.getTime()) return moment.format(shown.start);
    return sameDay(shown.start, shown.end)
      ? `${moment.format(shown.start)} – ${time.format(shown.end)}`
      : `${moment.format(shown.start)} – ${moment.format(shown.end)}`;
  };
  return (
    <Modal
      opened={event !== null}
      onClose={onClose}
      title={event?.title || t("editor.titlePlaceholder")}
      size="md"
    >
      {event && (
        <Stack gap="xs">
          <Text>{when(event)}</Text>
          {event.external?.location && (
            <Text>
              {t("calendar.place")}: {event.external.location}
            </Text>
          )}
          <Text size="sm" c="var(--bw-text-muted)">
            {t("calendar.readOnly", { name: event.collectionTitle })}
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              {t("calendar.close")}
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
