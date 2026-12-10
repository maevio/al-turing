// A date within text (ED-25, D-137): an inline element that stores only the day ("2026-12-24") and
// shows it in the date format of the interface (ui/dateFormat.ts). The insert menu makes one from
// words such as "morgen" or "nächsten Freitag" (dayWords.ts); a click on it changes the day. The
// core's search finds the stored day and the Markdown export writes it (crdt_text.rs,
// export/markdown.rs); copied as HTML it is a <time> element, which pasting reads back.
import { createReactInlineContentSpec } from "@blocknote/react";
import { Popover, Text, TextInput } from "@mantine/core";
import { CalendarDays } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useI18n, useOptionalI18n } from "../../i18n/I18nProvider";
import {
  dayKey,
  dayOfKey,
  dayText,
  formatDay,
  formatDayLong,
  interfaceLanguage,
  useDateFormats,
} from "../../ui/dateFormat";
import classes from "./DateChip.module.css";
import { dayFromWords } from "./dayWords";
import { useEditable } from "./pageLock";

type Translate = ReturnType<typeof useI18n>["t"];

const config = {
  type: "date",
  propSchema: { day: { default: "" } },
  content: "none",
} as const;

// A date made just now from the insert menu opens its field once; it has no id of its own, so the
// next one that shows up takes the mark – right away, or never (as a new formula, MathBlock.tsx).
const FRESH_MS = 1000;
let freshAt = Number.NEGATIVE_INFINITY;

export function markFreshDate(): void {
  freshAt = Date.now();
}

function takeFresh(): boolean {
  if (Date.now() - freshAt > FRESH_MS) return false;
  freshAt = Number.NEGATIVE_INFINITY;
  return true;
}

function DayText({ day, language, invalid }: { day: string; language: string; invalid: string }) {
  const date = dayOfKey(day);
  const { date: format } = useDateFormats();
  return (
    <span
      className={classes.date}
      data-day={day}
      data-invalid={date ? undefined : ""}
      title={date ? formatDayLong(date, language) : undefined}
    >
      <CalendarDays size={13} aria-hidden />
      {date ? formatDay(date, language, format) : invalid}
    </span>
  );
}

/** A date as the read view of a large page shows it (readModel.ts). */
export function DateChipView({ day }: { day: string }) {
  const { t, language } = useI18n();
  return <DayText day={day} language={language} invalid={t("date.invalid")} />;
}

function DayEditor(props: {
  day: string;
  language: string;
  t: Translate;
  opened: boolean;
  onOpen: () => void;
  onClose: () => void;
  onPick: (day: string) => void;
  children: ReactNode;
}) {
  const { day, language, t, opened, onOpen, onClose, onPick, children } = props;
  const [words, setWords] = useState("");
  const found = dayFromWords(words);
  const date = dayOfKey(day);
  const open = () => {
    setWords("");
    onOpen();
  };
  const preview = found
    ? formatDayLong(found, language)
    : words.trim() === ""
      ? t("date.wordsHint")
      : t("date.noDay");
  return (
    <Popover
      opened={opened}
      onChange={(next) => (next ? open() : onClose())}
      onClose={onClose}
      position="bottom-start"
      withinPortal
      trapFocus
      returnFocus={false}
      closeOnEscape
    >
      <Popover.Target>
        <button
          type="button"
          className={classes.target}
          // Keeps the caret where it is until the field takes the keyboard.
          onMouseDown={(event) => event.preventDefault()}
          onClick={opened ? onClose : open}
          aria-label={t("date.change", {
            date: date ? formatDayLong(date, language) : t("date.invalid"),
          })}
          aria-expanded={opened}
        >
          {children}
        </button>
      </Popover.Target>
      <Popover.Dropdown className={classes.dropdown}>
        <TextInput
          label={t("date.words")}
          placeholder={t("date.wordsPlaceholder")}
          value={words}
          data-autofocus
          onChange={(event) => setWords(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (!found) return;
            onPick(dayKey(found));
            onClose();
          }}
        />
        <Text size="xs" role="status" className={classes.preview}>
          {preview}
        </Text>
        <TextInput
          type="date"
          label={t("date.pick")}
          value={date ? day : ""}
          onChange={(event) => {
            const picked = dayOfKey(event.currentTarget.value);
            if (picked) onPick(dayKey(picked));
          }}
        />
      </Popover.Dropdown>
    </Popover>
  );
}

export const dateChip = createReactInlineContentSpec(config, {
  render: function DateChip({ inlineContent, updateInlineContent, editor }) {
    const i18n = useOptionalI18n();
    const editable = useEditable(editor) && i18n !== null;
    const [opened, setOpened] = useState(() => editable && takeFresh());
    const day = inlineContent.props.day;
    const language = i18n?.language ?? interfaceLanguage();
    const text = <DayText day={day} language={language} invalid={i18n?.t("date.invalid") ?? day} />;
    if (!editable || !i18n) return text;
    const close = () => {
      setOpened(false);
      editor.focus();
    };
    return (
      <DayEditor
        day={day}
        language={language}
        t={i18n.t}
        opened={opened}
        onOpen={() => setOpened(true)}
        onClose={close}
        onPick={(next) => updateInlineContent({ type: "date", props: { day: next } })}
      >
        {text}
      </DayEditor>
    );
  },
  // Other programs know no date element; the day as text in a <time> element is what they read.
  toExternalHTML: ({ inlineContent }) => (
    <time dateTime={inlineContent.props.day}>{dayText(inlineContent.props.day)}</time>
  ),
  // A <time> element with a day (from this app or a web page) becomes a date again.
  parse: (element) => {
    if (element.tagName !== "TIME") return undefined;
    const day = element.getAttribute("datetime") ?? "";
    return dayOfKey(day) ? { day } : undefined;
  },
});

/** The menu's way to insert a date: the day, then a space to type on. */
export function dateContent(date: Date) {
  return [{ type: "date" as const, props: { day: dayKey(date) } }, " "];
}
