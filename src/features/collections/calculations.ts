// Calculations at the foot of a table (DB-30): what each type of column can add up, and how a result
// reads. The core answers one summary per column (summarize_column); everything here works from it.
import type { ColumnSummary } from "../../core/ipc";
import type { MessageKey } from "../../i18n/messages";
import { formatDate, formatNumber } from "./cellValues";
import { type Property, RELATION } from "./schema";
import { FIELD_CHANGED, FIELD_CREATED, FIELD_TITLE } from "./view";

export const CALCULATIONS = [
  "count",
  "filled",
  "empty",
  "percentFilled",
  "percentEmpty",
  "sum",
  "average",
  "min",
  "max",
  "earliest",
  "latest",
  "checked",
  "unchecked",
  "percentChecked",
  "percentDone",
] as const;
export type Calculation = (typeof CALCULATIONS)[number];

export const isCalculation = (value: unknown): value is Calculation =>
  (CALCULATIONS as readonly unknown[]).includes(value);

const NAMES: Record<Calculation, MessageKey> = {
  count: "collection.calc.count",
  filled: "collection.calc.filled",
  empty: "collection.calc.empty",
  percentFilled: "collection.calc.percentFilled",
  percentEmpty: "collection.calc.percentEmpty",
  sum: "collection.calc.sum",
  average: "collection.calc.average",
  min: "collection.calc.min",
  max: "collection.calc.max",
  earliest: "collection.calc.earliest",
  latest: "collection.calc.latest",
  checked: "collection.calc.checked",
  unchecked: "collection.calc.unchecked",
  percentChecked: "collection.calc.percentChecked",
  percentDone: "collection.calc.percentDone",
};

/** The name of a calculation in the menu and in front of its result. */
export const calculationKey = (kind: Calculation): MessageKey => NAMES[kind];

const FILLED: Calculation[] = ["filled", "empty", "percentFilled", "percentEmpty"];

/** What a column can add up; the count of records goes with every column. */
export function calculationsFor(field: string, columns: Property[]): Calculation[] {
  if (field === FIELD_TITLE) return ["count", "filled", "empty"];
  if (field === FIELD_CREATED || field === FIELD_CHANGED) return ["count", "earliest", "latest"];
  switch (columns.find((column) => column.id === field)?.type) {
    case "number":
      return ["count", ...FILLED, "sum", "average", "min", "max"];
    case "date":
      return ["count", ...FILLED, "earliest", "latest"];
    case "checkbox":
      return ["count", "checked", "unchecked", "percentChecked"];
    case "status":
      return ["count", ...FILLED, "percentDone"];
    // Linked records are not added up (D-145).
    case RELATION:
    case undefined:
      return [];
    default:
      return ["count", ...FILLED];
  }
}

export interface CalculationContext {
  property: Property | undefined;
  language: string;
  t: (key: MessageKey) => string;
  /** The moments of "created" and "changed", as the table shows them. */
  formatTime: (ms: number) => string;
}

// Adding up leaves floating point noise (0.1 + 0.2 would show as 0.30000000000000004).
const clean = (value: number) => Number(value.toPrecision(15));

function share(part: number, all: number, language: string): string {
  if (all === 0) return "–";
  return new Intl.NumberFormat(language, { style: "percent", maximumFractionDigits: 0 }).format(
    part / all,
  );
}

function aNumber(value: number, { property, language }: CalculationContext, average = false) {
  const config = property?.config;
  if (!config) return new Intl.NumberFormat(language).format(clean(value));
  // An average of whole numbers needs no more than two places unless the property says so.
  const shown = average && config.decimals === null ? Math.round(value * 100) / 100 : value;
  return formatNumber(clean(shown), config, language);
}

function aMoment(
  kind: "earliest" | "latest",
  summary: ColumnSummary,
  context: CalculationContext,
): string {
  const day = kind === "earliest" ? summary.first : summary.last;
  if (day !== null) return formatDate({ t: "date", start: day }, context.language);
  const ms = kind === "earliest" ? summary.min : summary.max;
  return ms === null ? "–" : context.formatTime(ms);
}

/** The result of a calculation as the foot of the table shows it. */
export function formatCalculation(
  kind: Calculation,
  summary: ColumnSummary,
  context: CalculationContext,
): string {
  const { language } = context;
  const count = (value: number) => new Intl.NumberFormat(language).format(value);
  const empty = summary.records - summary.filled;
  switch (kind) {
    case "count":
      return count(summary.records);
    case "filled":
      return count(summary.filled);
    case "empty":
      return count(empty);
    case "percentFilled":
      return share(summary.filled, summary.records, language);
    case "percentEmpty":
      return share(empty, summary.records, language);
    case "sum":
      return aNumber(summary.sum, context);
    case "average":
      return summary.numbers === 0 ? "–" : aNumber(summary.sum / summary.numbers, context, true);
    case "min":
      return summary.min === null ? "–" : aNumber(summary.min, context);
    case "max":
      return summary.max === null ? "–" : aNumber(summary.max, context);
    case "earliest":
    case "latest":
      return aMoment(kind, summary, context);
    case "checked":
      return count(summary.checked);
    case "unchecked":
      return count(summary.records - summary.checked);
    case "percentChecked":
      return share(summary.checked, summary.records, language);
    case "percentDone":
      return share(summary.done, summary.records, language);
  }
}
