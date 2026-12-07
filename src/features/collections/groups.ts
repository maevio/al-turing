// Groups of records (DB-29): a table grouped by a property, and the columns of a board. One group
// per option of a selection, status or multiple selection (a record with several options stands in
// each of their groups), and "checked" / "not checked" for a checkbox. Each group is a question to
// the core of its own, so a group of 50,000 records costs no more than one of 50. "Without a value"
// takes in everything that fits no option in use, deleted options and old values of another type
// too, so that no record falls out of the view.
import type { CellValue, ViewFilter } from "../../core/ipc";
import type { MessageKey } from "../../i18n/messages";
import type { Property, PropertyOption } from "./schema";
import { inPhaseOrder, optionValue } from "./status";

export const NO_VALUE_GROUP = "no-value";
export const CHECKED_GROUP = "checked";
export const UNCHECKED_GROUP = "unchecked";

export interface RecordGroup {
  key: string;
  /** The option of the group; `null` for the group without a value and for a checkbox. */
  option: PropertyOption | null;
  /** What the core is asked, besides the filters of the view. */
  filter: ViewFilter;
  /** The value a record gets when it is created in this group or moved there; `null`: none. */
  value: CellValue | null;
}

/** Properties a board groups by: one value per record, so each card stands in one column. */
export const forBoard = (property: Property) =>
  property.type === "select" || property.type === "status";

/** Properties a table groups by. */
export const forTable = (property: Property) =>
  forBoard(property) || property.type === "multiSelect" || property.type === "checkbox";

function groupValue(property: Property, option: PropertyOption): CellValue {
  return property.type === "multiSelect"
    ? { t: "multiSelect", v: [option.id] }
    : optionValue(property, option.id);
}

/** The groups of a property, in their order; none for a property that cannot group. */
export function groupsOf(property: Property): RecordGroup[] {
  const field = property.id;
  if (property.type === "checkbox") {
    // Not done first, as with a status.
    return [
      { key: UNCHECKED_GROUP, option: null, filter: { field, op: "unchecked" }, value: null },
      {
        key: CHECKED_GROUP,
        option: null,
        filter: { field, op: "checked" },
        value: { t: "checkbox", v: true },
      },
    ];
  }
  if (!forTable(property)) return [];
  const inUse = property.options.filter((option) => option.deletedAt === null);
  const options = property.type === "status" ? inPhaseOrder(inUse) : inUse;
  return [
    {
      key: NO_VALUE_GROUP,
      option: null,
      filter: { field, op: "noOption", ids: options.map((option) => option.id) },
      value: null,
    },
    ...options.map(
      (option): RecordGroup => ({
        key: option.id,
        option,
        filter: { field, op: "anyOption", ids: [option.id] },
        value: groupValue(property, option),
      }),
    ),
  ];
}

/** What a group is called: its option, or what it holds. */
export function groupName(group: RecordGroup, t: (key: MessageKey) => string): string {
  if (group.option) return group.option.name;
  if (group.key === CHECKED_GROUP) return t("collection.group.checked");
  if (group.key === UNCHECKED_GROUP) return t("collection.group.unchecked");
  return t("collection.group.noValue");
}
