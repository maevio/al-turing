// Status properties (DB-08, D-135): options in three fixed phases. A value is the option, stored like
// a selection; its phase is a setting of the option. The core converts and sorts by the same rules
// (crates/notiz-core/src/collection/values.rs).
import type { CellValue } from "../../core/ipc";
import type { MessageKey } from "../../i18n/messages";
import { type NewOption, PHASES, type Phase, type Property, type PropertyOption } from "./schema";

const DEFAULT_COLORS = { todo: "gray", doing: "blue", done: "green" } as const;

export const phaseKey = (phase: Phase): MessageKey => `collection.phase.${phase}` as MessageKey;

/** The options a status starts with: one per phase, named like the phase. */
export function defaultStatusOptions(t: (key: MessageKey) => string): NewOption[] {
  return PHASES.map((phase) => ({
    name: t(phaseKey(phase)),
    phase,
    color: DEFAULT_COLORS[phase],
  }));
}

/**
 * The options a change of type creates: the texts that become options (a status puts them in its
 * first phase) – and for a status that would have no option at all, one per phase (the core's
 * preview counts on the same).
 */
export function optionsForTypeChange(
  property: Property,
  newType: string,
  names: string[],
  t: (key: MessageKey) => string,
): NewOption[] {
  if (newType !== "status") return names.map((name) => ({ name }));
  const inUse = property.options.some((option) => option.deletedAt === null);
  if (!inUse && names.length === 0) return defaultStatusOptions(t);
  return names.map((name) => ({ name, phase: PHASES[0] }));
}

/** A status lists its options by phase; within a phase, in their order. */
export function inPhaseOrder(options: PropertyOption[]): PropertyOption[] {
  return [...options].sort((a, b) => PHASES.indexOf(a.phase) - PHASES.indexOf(b.phase));
}

/** The value that chooses an option of a selection or a status. */
export function optionValue(property: Property, optionId: string): CellValue {
  return property.type === "status" ? { t: "status", v: optionId } : { t: "select", v: optionId };
}

/** The options in use of these phases: what a filter by phase asks for when it is applied. */
export function optionsInPhases(property: Property | undefined, phases: Phase[]): string[] {
  return (property?.options ?? [])
    .filter((option) => option.deletedAt === null && phases.includes(option.phase))
    .map((option) => option.id);
}
