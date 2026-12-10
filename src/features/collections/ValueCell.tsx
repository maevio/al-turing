// One value in the table (DB-04…11): an editor by the property's type. Plain inputs,
// because a screen of a large table holds hundreds of them. Every editor saves through the core
// when it is done and keeps what was entered until the answer is there; if saving fails, the stored
// value comes back and the table shows the error.
import { ActionIcon, Switch } from "@mantine/core";
import { ExternalLink, Mail, Phone } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type * as Y from "yjs";
import type { CellValue, LinkedRecord } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import { historyAction } from "../editor/historyKeys";
import { OpenLinkDialog } from "../editor/OpenLinkDialog";
import {
  barWidth,
  dayPart,
  editableNumber,
  formatNumber,
  momentOf,
  momentPart,
  parseNumber,
  toggledAllDay,
} from "./cellValues";
import classes from "./collections.module.css";
import { type LinkKind, linkTarget } from "./linkValues";
import { OptionPicker } from "./OptionPicker";
import { RelationPicker } from "./RelationPicker";
import { RichTextField } from "./RichTextField";
import { addOption, PHASES, type Property, RELATION } from "./schema";
import { inPhaseOrder, optionValue } from "./status";

interface Props {
  doc: Y.Doc;
  property: Property;
  value: CellValue | undefined;
  /** "Preis von „Milch“": cells are told apart by more than their column. */
  label: string;
  endLabel: string;
  /** Text values can be formatted here (on the record's page). */
  rich?: boolean;
  /** The records a relation links to, as the row shows them (DB-15). */
  links?: LinkedRecord[];
  /** Resolves once the table shows the result (it handles and shows errors itself). */
  onSave: (value: CellValue | null) => Promise<void>;
}

/**
 * Enter finishes a field. Undo while typing takes back what was typed since the field was entered;
 * only after that does undo go on to the changes already saved. Done here because WebKit's own undo
 * reverts more than the typing (see historyKeys.ts).
 */
function fieldKeys(event: KeyboardEvent<HTMLInputElement>, typing: boolean, discard: () => void) {
  if (event.key === "Enter") {
    event.currentTarget.blur();
  } else if (typing && historyAction(event.nativeEvent) === "undo") {
    event.preventDefault();
    discard();
  }
}

/** A line of text, saved when leaving the field; also the title of a record. */
export function TextField({
  value,
  label,
  placeholder,
  autoFocus,
  inputMode,
  onCommit,
  onLeave,
}: {
  value: string;
  label: string;
  placeholder?: string;
  autoFocus?: boolean;
  /** For addresses and phone numbers: their keyboard, and no spell checking. */
  inputMode?: "url" | "email" | "tel";
  onCommit: (text: string) => Promise<void>;
  /** Left without a change. */
  onLeave?: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  // A new record's title is where typing goes next, also if its row was in sight already.
  useEffect(() => {
    if (autoFocus) field.current?.focus();
  }, [autoFocus]);
  return (
    <input
      ref={field}
      className={classes.cellInput}
      aria-label={label}
      placeholder={placeholder}
      inputMode={inputMode}
      spellCheck={inputMode ? false : undefined}
      // In the peek its focus trap looks for this mark when it opens (Mantine).
      data-autofocus={autoFocus || undefined}
      data-dirty={draft !== null && draft !== value}
      value={draft ?? value}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={() => {
        if (draft === null || draft === value) {
          setDraft(null);
          onLeave?.();
          return;
        }
        void onCommit(draft).finally(() => setDraft(null));
      }}
      onKeyDown={(event) => fieldKeys(event, draft !== null, () => setDraft(null))}
    />
  );
}

function NumberCell({
  property,
  value,
  label,
  onSave,
}: Pick<Props, "property" | "label" | "onSave"> & { value: number | null }) {
  const { t, language } = useI18n();
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const initial = value === null ? "" : editableNumber(value, language);
  const invalid = draft !== null && draft.trim() !== "" && parseNumber(draft) === null;
  const shown = value === null ? "" : formatNumber(value, property.config, language);
  return (
    <div className={classes.number}>
      <div className={classes.numberLine}>
        <input
          className={classes.cellInput}
          inputMode="decimal"
          aria-label={label}
          aria-invalid={invalid}
          data-dirty={draft !== null && draft !== initial}
          value={draft ?? (focused ? initial : shown)}
          onFocus={(event) => {
            // The field now shows the plain number: selected, so that typing replaces it (as when
            // tabbing into a field).
            flushSync(() => setFocused(true));
            event.currentTarget.select();
          }}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={() => {
            setFocused(false);
            if (draft === null || draft === initial) {
              setDraft(null);
              return;
            }
            const number = parseNumber(draft);
            if (draft.trim() !== "" && number === null) return; // Stays here with its hint.
            const next = number === null ? null : ({ t: "number", v: number } as const);
            void onSave(next).finally(() => setDraft(null));
          }}
          onKeyDown={(event) => fieldKeys(event, draft !== null, () => setDraft(null))}
        />
        {invalid && (
          <span role="alert" className={classes.hint}>
            {t("collection.notANumber")}
          </span>
        )}
      </div>
      {property.config.bar && value !== null && (
        <div className={classes.barTrack} aria-hidden>
          <div className={classes.bar} style={{ width: `${barWidth(value)}%` }} />
        </div>
      )}
    </div>
  );
}

function DateCell({
  property,
  value,
  label,
  endLabel,
  rich,
  onSave,
}: Pick<Props, "property" | "label" | "endLabel" | "rich" | "onSave"> & {
  value: Extract<CellValue, { t: "date" }> | null;
}) {
  const { t } = useI18n();
  const { withTime, range } = property.config;
  // A stored whole day stays a day where the property has times (an all-day event, G6): it is
  // edited as a day, not as midnight; emptying the field makes room for a time again.
  const timed = withTime && !(value && value.start.length === 10);
  const toField = timed ? momentPart : dayPart;
  const fromField = (text: string) =>
    timed ? momentOf(text, -new Date(text).getTimezoneOffset()) : text;
  const zone = timed ? { tz: Intl.DateTimeFormat().resolvedOptions().timeZone } : {};
  const save = (start: string, end: string | undefined) => {
    if (!start) {
      void onSave(null);
      return;
    }
    void onSave({
      t: "date",
      start: fromField(start),
      ...(end ? { end: fromField(end) } : {}),
      ...zone,
    });
  };
  const start = value ? toField(value.start) : "";
  const end = value?.end ? toField(value.end) : "";
  const type = timed ? "datetime-local" : "date";
  return (
    <div className={classes.dates}>
      <input
        // Date fields keep half-typed input to themselves: saved values come back through `key`.
        key={`start-${type}-${start}`}
        className={classes.cellInput}
        type={type}
        aria-label={label}
        defaultValue={start}
        onBlur={(event) => {
          // Half-typed reads as empty; that must not delete what is stored.
          if (event.currentTarget.validity.badInput) return;
          const text = event.currentTarget.value;
          if (text !== start) save(text, end || undefined);
        }}
      />
      {/* A range also shows an end that is already stored when "range" was switched off. */}
      {(range || end) && (
        <input
          key={`end-${type}-${end}`}
          className={classes.cellInput}
          type={type}
          aria-label={endLabel}
          defaultValue={end}
          disabled={!start}
          onBlur={(event) => {
            if (event.currentTarget.validity.badInput) return;
            const text = event.currentTarget.value;
            if (text !== end) save(start, text || undefined);
          }}
        />
      )}
      {/* On the record's page, a value with times can become whole days and back (an all-day event). */}
      {rich && withTime && value && (
        <Switch
          size="xs"
          className={classes.allDay}
          label={t("collection.allDay")}
          aria-label={t("collection.allDayOf", { name: property.name })}
          checked={value.start.length === 10}
          onChange={(event) =>
            void onSave(
              toggledAllDay(
                value,
                event.currentTarget.checked,
                range,
                Intl.DateTimeFormat().resolvedOptions().timeZone,
              ),
            )
          }
        />
      )}
    </div>
  );
}

const LINK_ICONS = { url: ExternalLink, email: Mail, phone: Phone };
const LINK_INPUTS = { url: "url", email: "email", phone: "tel" } as const;

/**
 * A web address, an e-mail address or a phone number (DB-11): typed like a text. When it looks like
 * one, the button next to it opens it after the same question as a link in the text (ED-22).
 */
function LinkCell({
  kind,
  value,
  label,
  onSave,
}: Pick<Props, "label" | "onSave"> & { kind: LinkKind; value: string }) {
  const { t } = useI18n();
  const [link, setLink] = useState<string | null>(null);
  const target = linkTarget(kind, value);
  const Icon = LINK_ICONS[kind];
  const action = t(`collection.openLink.${kind}` as MessageKey, { value });
  return (
    <div className={classes.link}>
      <TextField
        label={label}
        value={value}
        inputMode={LINK_INPUTS[kind]}
        onCommit={(text) => onSave(text.trim() === "" ? null : { t: kind, v: text.trim() })}
      />
      {target && (
        <ActionIcon
          variant="subtle"
          size="sm"
          className={classes.linkOpen}
          aria-label={action}
          title={action}
          onClick={() => setLink(target)}
        >
          <Icon size={14} aria-hidden />
        </ActionIcon>
      )}
      {/* Only while asking: a table holds many of these cells. */}
      {link !== null && <OpenLinkDialog url={link} onClose={() => setLink(null)} />}
    </div>
  );
}

function SelectCell({ doc, property, value, label, onSave }: Props) {
  const multiple = property.type === "multiSelect";
  const status = property.type === "status";
  // Clicks can be faster than the answer: each one builds on the one before.
  const [pending, setPending] = useState<string[] | null>(null);
  const stored =
    value?.t === "select" || value?.t === "status"
      ? [value.v]
      : value?.t === "multiSelect"
        ? value.v
        : ([] as string[]);
  return (
    <OptionPicker
      label={label}
      options={status ? inPhaseOrder(property.options) : property.options}
      selected={pending ?? stored}
      multiple={multiple}
      phased={status}
      // Typed into a status, a new option is not begun yet.
      onCreate={(name) => addOption(doc, property.id, name, status ? PHASES[0] : undefined)}
      onChange={(ids) => {
        const first = ids[0];
        const next: CellValue | null =
          first === undefined
            ? null
            : multiple
              ? { t: "multiSelect", v: ids }
              : optionValue(property, first);
        setPending(ids);
        void onSave(next).finally(() => setPending(null));
      }}
    />
  );
}

function Editor(props: Props) {
  const { property, value, label, onSave } = props;
  switch (property.type) {
    case "number":
      return (
        <NumberCell
          property={property}
          label={label}
          onSave={onSave}
          value={value?.t === "number" ? value.v : null}
        />
      );
    case "select":
    case "multiSelect":
    case "status":
      return <SelectCell {...props} />;
    case RELATION:
      return (
        <RelationPicker
          property={property}
          links={props.links ?? []}
          label={label}
          wrap={props.rich}
          onSave={onSave}
        />
      );
    case "date":
      return (
        <DateCell
          property={property}
          label={label}
          endLabel={props.endLabel}
          rich={props.rich}
          onSave={onSave}
          value={value?.t === "date" ? value : null}
        />
      );
    case "url":
    case "email":
    case "phone":
      return (
        <LinkCell
          kind={property.type}
          label={label}
          onSave={onSave}
          value={value?.t === property.type ? value.v : ""}
        />
      );
    case "checkbox":
      return (
        <input
          type="checkbox"
          className={classes.cellCheckbox}
          aria-label={label}
          checked={value?.t === "checkbox" && value.v}
          onChange={(event) => void onSave({ t: "checkbox", v: event.currentTarget.checked })}
        />
      );
    default:
      // Formatting is offered on the record's page; in the table, a formatted text still shows it.
      if (props.rich || value?.t === "richText") {
        return (
          <RichTextField
            label={label}
            text={value?.t === "text" || value?.t === "richText" ? value.v : ""}
            marks={value?.t === "richText" ? value.marks : []}
            onCommit={(text, marks) =>
              onSave(text === "" ? null : { t: "richText", v: text, marks })
            }
          />
        );
      }
      return (
        <TextField
          label={label}
          value={value?.t === "text" ? value.v : ""}
          onCommit={(text) => onSave(text === "" ? null : { t: "text", v: text })}
        />
      );
  }
}

export function ValueCell(props: Props) {
  const { t } = useI18n();
  const old = props.value?.t === "raw" ? props.value.text : null;
  return (
    <>
      {old !== null && (
        <span className={classes.oldValue} title={t("collection.oldValueHint")}>
          {t("collection.oldValue", { text: old })}
        </span>
      )}
      <Editor {...props} />
    </>
  );
}
