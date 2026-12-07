// Language and region on this device (D-134, D-137): the language of the app, also in the status bar and
// the command palette, the day a week begins with, and how dates and times are written.
import { SegmentedControl, Select, Stack, Text } from "@mantine/core";
import { useI18n } from "../../i18n/I18nProvider";
import { isLanguage, LANGUAGES, type Language, type MessageKey } from "../../i18n/messages";
import {
  DATE_FORMATS,
  type DateFormat,
  formatDay,
  formatTime,
  isDateFormat,
  isTimeFormat,
  setDateFormat,
  setTimeFormat,
  useDateFormats,
} from "../../ui/dateFormat";
import { isWeekStart, setWeekStart, useWeekStart } from "../../ui/weekStart";
import classes from "./settings.module.css";

const LANGUAGE_NAMES: Record<Language, string> = { de: "Deutsch", en: "English" };

const DATE_LABELS: Record<DateFormat, MessageKey> = {
  auto: "region.dateAuto",
  dmy: "region.dateDmy",
  "dmy-slash": "region.dateDmySlash",
  mdy: "region.dateMdy",
  ymd: "region.dateYmd",
  long: "region.dateLong",
};

/** Date and time format (SET-12): each choice shows today and now as it would write them. */
function DateFormatChoice() {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const now = new Date();
  return (
    <Stack gap="xs">
      <Text fw={600} id="region-date-format">
        {t("region.dateFormat")}
      </Text>
      <Select
        aria-labelledby="region-date-format"
        className={classes.wideChoice}
        w={320}
        allowDeselect={false}
        value={formats.date}
        onChange={(value) => isDateFormat(value) && setDateFormat(value)}
        data={DATE_FORMATS.map((format) => ({
          value: format,
          label: t(DATE_LABELS[format], { example: formatDay(now, language, format) }),
        }))}
      />
      <Text fw={600} id="region-time-format">
        {t("region.timeFormat")}
      </Text>
      <SegmentedControl
        aria-labelledby="region-time-format"
        className={classes.wideChoice}
        value={formats.time}
        onChange={(value) => isTimeFormat(value) && setTimeFormat(value)}
        data={[
          { value: "auto", label: t("region.timeAuto") },
          {
            value: "24h",
            label: t("region.time24", { example: formatTime(now, language, "24h") }),
          },
          {
            value: "12h",
            label: t("region.time12", { example: formatTime(now, language, "12h") }),
          },
        ]}
      />
      <Text size="sm" className={classes.muted}>
        {t("region.dateFormatHint")}
      </Text>
    </Stack>
  );
}

export function LanguageSection() {
  const { t, language, setLanguage } = useI18n();
  const weekStart = useWeekStart();
  return (
    <Stack gap="lg">
      <Stack gap="xs">
        <Text fw={600} id="appearance-language">
          {t("appearance.language")}
        </Text>
        <SegmentedControl
          aria-labelledby="appearance-language"
          className={classes.wideChoice}
          value={language}
          onChange={(value) => isLanguage(value) && setLanguage(value)}
          data={LANGUAGES.map((code) => ({ value: code, label: LANGUAGE_NAMES[code] }))}
        />
      </Stack>
      <Stack gap="xs">
        <Text fw={600} id="region-week-start">
          {t("region.weekStart")}
        </Text>
        <SegmentedControl
          aria-labelledby="region-week-start"
          className={classes.wideChoice}
          value={weekStart}
          onChange={(value) => isWeekStart(value) && setWeekStart(value)}
          data={[
            { value: "monday", label: t("region.monday") },
            { value: "sunday", label: t("region.sunday") },
          ]}
        />
        <Text size="sm" className={classes.muted}>
          {t("region.weekStartHint")}
        </Text>
      </Stack>
      <DateFormatChoice />
    </Stack>
  );
}
