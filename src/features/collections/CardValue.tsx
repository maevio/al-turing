// A value as cards and lists show it (DB-19, DB-20, DB-22): compact and read only. Options and linked
// records are chips, numbers and dates appear as their property formats them.
import type { CellValue, LinkedRecord, RecordRow } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { useDateFormats } from "../../ui/dateFormat";
import { formatDate, formatNumber } from "./cellValues";
import classes from "./collections.module.css";
import { OptionChip } from "./OptionPicker";
import { type Property, RELATION } from "./schema";

/** What a card shows of a property: a relation's linked records travel apart from the values. */
export function cardValueOf(row: RecordRow, property: Property): CellValue | undefined {
  if (property.type !== RELATION) return row.values[property.id];
  const links = row.links?.[property.id] ?? [];
  return links.length > 0 ? { t: "relation", v: links.map((link) => link.id) } : undefined;
}

export function CardValue({
  property,
  value,
  links = [],
}: {
  property: Property;
  value: CellValue;
  /** The records a relation links to, as the row shows them. */
  links?: LinkedRecord[];
}) {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const option = (id: string) => property.options.find((candidate) => candidate.id === id);
  switch (value.t) {
    case "select":
      return <OptionChip option={option(value.v)} />;
    case "status":
      return <OptionChip option={option(value.v)} phased />;
    case "multiSelect":
      return (
        <span className={classes.cardChips}>
          {value.v.map((id) => (
            <OptionChip key={id} option={option(id)} />
          ))}
        </span>
      );
    case "relation":
      return (
        <span className={classes.cardChips}>
          {value.v.map((id) => (
            <span key={id} className={classes.chip}>
              {links.find((link) => link.id === id)?.title || t("sidebar.untitled")}
            </span>
          ))}
        </span>
      );
    case "number":
      return <span>{formatNumber(value.v, property.config, language)}</span>;
    case "date":
      return <span>{formatDate(value, language, formats)}</span>;
    case "checkbox":
      return <span>{value.v ? "✓" : "✗"}</span>;
    case "text":
    case "richText":
    case "url":
    case "email":
    case "phone":
      return <span>{value.v}</span>;
    case "raw":
      return (
        <span className={classes.oldValue}>{t("collection.oldValue", { text: value.text })}</span>
      );
  }
}
