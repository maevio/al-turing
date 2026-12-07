// A value as cards and lists show it (DB-19, DB-20, DB-22): compact and read only. Options are chips,
// numbers and dates appear as their property formats them.
import type { CellValue } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { useDateFormats } from "../../ui/dateFormat";
import { formatDate, formatNumber } from "./cellValues";
import classes from "./collections.module.css";
import { OptionChip } from "./OptionPicker";
import type { Property } from "./schema";

export function CardValue({ property, value }: { property: Property; value: CellValue }) {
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
