// The filters of a view (DB-26): what can be asked of each type of property, and how that becomes a
// question to the core. Dates relative to today are worked out when asking, with the local date
// (docs/DATABASES.md §6). A filter on a deleted property is not lost, only switched off until the
// property comes back (CONCEPTS 3.6).
import type { ViewFilter } from "../../core/ipc";
import { daysIntoWeek, type WeekStart, weekStartNow } from "../../ui/weekStart";
import { isPhase, type Phase, type Property, RELATION } from "./schema";
import { optionsInPhases } from "./status";
import { FIELD_CHANGED, FIELD_CREATED, FIELD_TITLE } from "./view";

export const RELATIVE_DAYS = [
  "today",
  "yesterday",
  "tomorrow",
  "thisWeek",
  "thisMonth",
  "last7",
  "next7",
  "last30",
  "next30",
] as const;
export type RelativeDays = (typeof RELATIVE_DAYS)[number];

const TEXT_OPS = ["contains", "notContains", "textIs", "textIsNot", "empty", "notEmpty"] as const;
const NUMBER_OPS = [
  "equals",
  "notEquals",
  "less",
  "lessOrEqual",
  "greater",
  "greaterOrEqual",
  "empty",
  "notEmpty",
] as const;
const OPTION_OPS = ["anyOption", "noOption", "empty", "notEmpty"] as const;
// On the titles of the linked records (DB-15); whether one is linked at all.
const RELATION_OPS = ["contains", "notContains", "empty", "notEmpty"] as const;
// By phase: becomes the phase's options when asked, so an option added later counts right away.
const STATUS_OPS = ["phaseIs", "phaseIsNot", ...OPTION_OPS] as const;
const DATE_OPS = [
  "dateOn",
  "dateBefore",
  "dateAfter",
  ...RELATIVE_DAYS,
  "empty",
  "notEmpty",
] as const;
const SYSTEM_DATE_OPS = ["dateOn", "dateBefore", "dateAfter", ...RELATIVE_DAYS] as const;
const CHECKBOX_OPS = ["checked", "unchecked"] as const;

export type FilterOp =
  | (typeof TEXT_OPS)[number]
  | (typeof NUMBER_OPS)[number]
  | (typeof STATUS_OPS)[number]
  | (typeof DATE_OPS)[number]
  | (typeof CHECKBOX_OPS)[number];

/** A filter as a view keeps it; its operand stays even if the operator does not need it now. */
export interface StoredFilter {
  id: string;
  field: string;
  op: FilterOp;
  text?: string;
  number?: number;
  ids?: string[];
  phases?: Phase[];
  day?: string;
}

export function operatorsFor(field: string, properties: Property[]): readonly FilterOp[] {
  if (field === FIELD_TITLE) return TEXT_OPS;
  if (field === FIELD_CREATED || field === FIELD_CHANGED) return SYSTEM_DATE_OPS;
  switch (properties.find((property) => property.id === field)?.type) {
    case "number":
      return NUMBER_OPS;
    case "select":
    case "multiSelect":
      return OPTION_OPS;
    case "status":
      return STATUS_OPS;
    case "date":
      return DATE_OPS;
    case "checkbox":
      return CHECKBOX_OPS;
    case RELATION:
      return RELATION_OPS;
    default:
      return TEXT_OPS;
  }
}

/** A new filter on a field: its first operator, nothing filled in yet. */
export function newFilter(field: string, properties: Property[]): StoredFilter {
  return {
    id: crypto.randomUUID(),
    field,
    op: operatorsFor(field, properties)[0] ?? "notEmpty",
  };
}

const two = (value: number) => String(value).padStart(2, "0");
const dayOf = (date: Date) =>
  `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
const addDays = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const localMidnight = (day: string) => {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, date ?? 1).getTime();
};

/** The days of a relative filter: from the first, up to but not including the last. */
function relativeRange(
  op: RelativeDays,
  today: Date,
  weekStart: WeekStart,
): { from: string; until: string } {
  const days = (first: number, last: number) => ({
    from: dayOf(addDays(today, first)),
    until: dayOf(addDays(today, last)),
  });
  switch (op) {
    case "today":
      return days(0, 1);
    case "yesterday":
      return days(-1, 0);
    case "tomorrow":
      return days(1, 2);
    case "thisWeek": {
      // Seven days from the first day of the week chosen on this device (D-134).
      const first = -daysIntoWeek(today, weekStart);
      return days(first, first + 7);
    }
    case "thisMonth":
      return {
        from: dayOf(new Date(today.getFullYear(), today.getMonth(), 1)),
        until: dayOf(new Date(today.getFullYear(), today.getMonth() + 1, 1)),
      };
    case "last7":
      return days(-6, 1);
    case "next7":
      return days(0, 7);
    case "last30":
      return days(-29, 1);
    case "next30":
      return days(0, 30);
  }
}

const nextDay = (day: string) => {
  const [year, month, date] = day.split("-").map(Number);
  return dayOf(new Date(year ?? 1970, (month ?? 1) - 1, (date ?? 1) + 1));
};

/** The days a date filter asks for; `null` if the day is not filled in yet. */
function dayRange(
  filter: StoredFilter,
  today: Date,
  weekStart: WeekStart,
): { from?: string; until?: string } | null {
  switch (filter.op) {
    case "dateOn":
      return filter.day ? { from: filter.day, until: nextDay(filter.day) } : null;
    case "dateBefore":
      return filter.day ? { until: filter.day } : null;
    case "dateAfter":
      return filter.day ? { from: nextDay(filter.day) } : null;
    default:
      return (RELATIVE_DAYS as readonly string[]).includes(filter.op)
        ? relativeRange(filter.op as RelativeDays, today, weekStart)
        : null;
  }
}

function toCore(
  filter: StoredFilter,
  properties: Property[],
  today: Date,
  weekStart: WeekStart,
): ViewFilter[] {
  const { field, op } = filter;
  const range = dayRange(filter, today, weekStart);
  if (range) {
    // "Created" and "changed" are moments: the day counts from local midnight. Values of a date
    // property count on the day they were entered, which the core compares as text (G6).
    if (field === FIELD_CREATED || field === FIELD_CHANGED) {
      return [
        ...(range.from
          ? [{ field, op: "greaterOrEqual" as const, number: localMidnight(range.from) }]
          : []),
        ...(range.until
          ? [{ field, op: "less" as const, number: localMidnight(range.until) }]
          : []),
      ];
    }
    return [{ field, op: "dateRange", from: range.from ?? null, until: range.until ?? null }];
  }
  switch (op) {
    case "contains":
    case "notContains":
    case "textIs":
    case "textIsNot":
      return filter.text ? [{ field, op, text: filter.text }] : [];
    case "equals":
    case "notEquals":
    case "less":
    case "lessOrEqual":
    case "greater":
    case "greaterOrEqual":
      return filter.number === undefined ? [] : [{ field, op, number: filter.number }];
    case "anyOption":
    case "noOption":
      return filter.ids?.length ? [{ field, op, ids: filter.ids }] : [];
    case "phaseIs":
    case "phaseIsNot": {
      const phases = (filter.phases ?? []).filter(isPhase);
      if (phases.length === 0) return [];
      // A phase without options asks for none: nothing is in it, everything is not.
      const ids = optionsInPhases(
        properties.find((property) => property.id === field),
        phases,
      );
      return [{ field, op: op === "phaseIs" ? "anyOption" : "noOption", ids }];
    }
    case "checked":
    case "unchecked":
    case "empty":
    case "notEmpty":
      return [{ field, op }];
    default:
      return [];
  }
}

const SYSTEM_FIELDS: readonly string[] = [FIELD_TITLE, FIELD_CREATED, FIELD_CHANGED];

/** Whether a filter or sort works now: its property exists and is not deleted. */
export function fieldInUse(field: string, properties: Property[]): boolean {
  return SYSTEM_FIELDS.includes(field) || properties.some((property) => property.id === field);
}

/** What the core is asked: only filters that are filled in, on properties in use. */
export function coreFilters(
  filters: StoredFilter[],
  properties: Property[],
  today: Date = new Date(),
  weekStart: WeekStart = weekStartNow(),
): ViewFilter[] {
  return filters
    .filter((filter) => fieldInUse(filter.field, properties))
    .flatMap((filter) => toCore(filter, properties, today, weekStart));
}
