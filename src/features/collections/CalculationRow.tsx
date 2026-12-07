// The foot of a table (DB-30): one calculation per column, chosen from a small menu. Columns without
// one show "Calculate" only under the mouse or the keyboard, so the foot stays quiet.
import { Menu, UnstyledButton } from "@mantine/core";
import { Check } from "lucide-react";
import type { ColumnSummary } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import {
  type Calculation,
  type CalculationContext,
  calculationKey,
  calculationsFor,
  formatCalculation,
  isCalculation,
} from "./calculations";
import classes from "./collections.module.css";
import type { Property } from "./schema";
import { FIELD_TITLE } from "./view";

interface CellProps {
  field: string;
  name: string;
  kind: Calculation | null;
  summary: ColumnSummary | undefined;
  options: Calculation[];
  context: CalculationContext;
  onChange: (field: string, kind: Calculation | null) => void;
}

function CalculationCell({ field, name, kind, summary, options, context, onChange }: CellProps) {
  const { t } = useI18n();
  if (options.length === 0) return null;
  const result = kind && summary ? formatCalculation(kind, summary, context) : "…";
  const label = kind
    ? t("collection.calc.result", { name, result: `${t(calculationKey(kind))} ${result}` })
    : t("collection.calc.choose", { name });
  return (
    <Menu withinPortal position="top-end" shadow="sm">
      <Menu.Target>
        <UnstyledButton className={classes.calcButton} aria-label={label} title={label}>
          {kind ? (
            <>
              <span className={classes.calcName}>{t(calculationKey(kind))}</span>
              <span className={classes.calcValue}>{result}</span>
            </>
          ) : (
            <span className={classes.calcEmpty}>{t("collection.calc.none")}</span>
          )}
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        {options.map((option) => (
          <Menu.Item
            key={option}
            rightSection={option === kind ? <Check size={12} aria-hidden /> : null}
            onClick={() => onChange(field, option)}
          >
            {t(calculationKey(option))}
          </Menu.Item>
        ))}
        {kind && (
          <>
            <Menu.Divider />
            <Menu.Item onClick={() => onChange(field, null)}>
              {t("collection.calc.remove")}
            </Menu.Item>
          </>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}

interface Props {
  /** The place of the foot among the rows of the table, for screen readers. */
  rowIndex: number;
  /** The columns after the title, as the table shows them. */
  fields: string[];
  columns: Property[];
  template: string;
  pinned: boolean;
  /** As the view keeps them: field → kind. */
  calculations: Readonly<Record<string, string>>;
  summaries: ReadonlyMap<string, ColumnSummary>;
  nameOf: (field: string) => string;
  context: Omit<CalculationContext, "property">;
  onChange: (field: string, kind: Calculation | null) => void;
}

export function CalculationRow({
  rowIndex,
  fields,
  columns,
  template,
  pinned,
  calculations,
  summaries,
  nameOf,
  context,
  onChange,
}: Props) {
  const { t } = useI18n();
  return (
    <tfoot className={classes.footerRow}>
      <tr
        aria-rowindex={rowIndex}
        className={classes.footerLine}
        style={{ gridTemplateColumns: template }}
      >
        {[FIELD_TITLE, ...fields].map((field) => {
          const options = calculationsFor(field, columns);
          const stored = calculations[field];
          return (
            <td
              key={field}
              className={`${classes.footerCell} ${field === FIELD_TITLE && pinned ? classes.footerPinned : ""}`}
            >
              <CalculationCell
                field={field}
                name={field === FIELD_TITLE ? t("collection.title") : nameOf(field)}
                // A calculation the column's type no longer offers waits until it fits again.
                kind={isCalculation(stored) && options.includes(stored) ? stored : null}
                summary={summaries.get(field)}
                options={options}
                context={{
                  ...context,
                  property: columns.find((column) => column.id === field),
                }}
                onChange={onChange}
              />
            </td>
          );
        })}
        <td className={classes.footerCell} />
      </tr>
    </tfoot>
  );
}
