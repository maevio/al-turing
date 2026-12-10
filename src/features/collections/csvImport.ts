// The plan of a CSV import (IO-06): which column goes where. Worked out here from what the file looks
// like and what the collection already has; the person can change all of it before anything happens.
import type * as Y from "yjs";
import type { CsvColumn } from "../../core/ipc";
import {
  addOption,
  addProperty,
  type NewOption,
  PHASES,
  PROPERTY_TYPES,
  type Property,
  type PropertyType,
  RELATION,
} from "./schema";
import { FIELD_TITLE } from "./view";

export const SKIP = "skip";
export const NEW_PROPERTY = "new";

export interface ColumnPlan {
  /** `@title`, a property id, a new property, or not at all. */
  target: string;
  /** The type of a new property. */
  type: PropertyType;
}

const TITLE_NAMES = ["titel", "title", "name"];

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const asType = (guessed: string): PropertyType =>
  (PROPERTY_TYPES as readonly string[]).includes(guessed) ? (guessed as PropertyType) : "text";

/** Properties a column can go to: linked records are not read from a file (D-145). */
export const csvTargets = (properties: Property[]): Property[] =>
  properties.filter((property) => property.type !== RELATION);

/** What a column starts as: the title if it is called so (or else the first column), a property of the same name, or a new one. */
export function initialPlan(columns: CsvColumn[], properties: Property[]): ColumnPlan[] {
  const named = columns.findIndex((column) =>
    TITLE_NAMES.includes(column.name.trim().toLowerCase()),
  );
  const titleAt = named === -1 ? 0 : named;
  return columns.map((column, at) => {
    const type = asType(column.guessed);
    if (at === titleAt) return { target: FIELD_TITLE, type };
    const existing = csvTargets(properties).find((property) => same(property.name, column.name));
    return { target: existing?.id ?? NEW_PROPERTY, type };
  });
}

/**
 * Makes the schema ready: new properties, and options for the values of select and status columns
 * (a new status without any value gets `statusDefaults`). Returns which column goes to which field.
 * Only then may the core import (it reads the saved schema).
 */
export function prepareSchema(
  doc: Y.Doc,
  columns: CsvColumn[],
  plan: ColumnPlan[],
  properties: Property[],
  statusDefaults: NewOption[] = [],
): { column: number; field: string }[] {
  const mappings: { column: number; field: string }[] = [];
  doc.transact(() => {
    plan.forEach((step, at) => {
      const column = columns[at];
      if (!column || step.target === SKIP) return;
      if (step.target === FIELD_TITLE) {
        mappings.push({ column: at, field: FIELD_TITLE });
        return;
      }
      const isNew = step.target === NEW_PROPERTY;
      const id = isNew ? addProperty(doc, column.name || `#${at + 1}`, step.type) : step.target;
      const type = isNew ? step.type : properties.find((one) => one.id === id)?.type;
      if (type === "select" || type === "multiSelect" || type === "status") {
        const known = properties.find((one) => one.id === id)?.options ?? [];
        // A cell of a multi-select holds several options; a selection's cell is one option. New
        // options of a status are not begun yet.
        const values = type === "multiSelect" ? column.parts : column.distinct;
        for (const value of values) {
          if (!known.some((option) => option.deletedAt === null && same(option.name, value))) {
            addOption(doc, id, value, type === "status" ? PHASES[0] : undefined);
          }
        }
        if (type === "status" && isNew && values.length === 0) {
          for (const option of statusDefaults) {
            addOption(doc, id, option.name, option.phase, option.color);
          }
        }
      }
      mappings.push({ column: at, field: id });
    });
  });
  return mappings;
}
