// Schedules of templates on the workspace document (TPL-04, D-112, docs/TEMPLATES.md §11). A
// schedule belongs to one template, so it is exported, backed up and later synced with the
// workspace. Each field is a field of its own: one device changing the schedule while another notes
// a done day keeps both changes. When something is due is worked out in features/templates.
import * as Y from "yjs";

export type Repeat = "day" | "week" | "month";

/** Where made items go: below a page of the tree (or at the top), or into a collection. */
export type ScheduleTarget =
  | { kind: "page"; parentId: string | null }
  | { kind: "record"; collectionId: string };

/** What the user chooses. */
export interface ScheduleSettings {
  repeat: Repeat;
  /** Days of the week for "week", ISO numbers 1 (Monday) to 7 (Sunday). */
  weekdays: number[];
  /** Day of the month for "month"; shorter months use their last day. */
  monthDay: number;
  target: ScheduleTarget;
}

export interface Schedule extends ScheduleSettings {
  templateId: string;
  /** The first day that counts, "YYYY-MM-DD": the day the schedule was made. */
  from: string;
  /** The last day handled (made or skipped), or null before the first. */
  lastDone: string | null;
}

const SCHEDULES = "schedules";
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function schedulesMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
  return doc.getMap<Y.Map<unknown>>(SCHEDULES);
}

function readTarget(entry: Y.Map<unknown>): ScheduleTarget | null {
  const kind = entry.get("target");
  if (kind === "page") {
    const parent = entry.get("parentId");
    return { kind, parentId: typeof parent === "string" ? parent : null };
  }
  const collection = entry.get("collectionId");
  if (kind === "record" && typeof collection === "string")
    return { kind, collectionId: collection };
  return null;
}

function readSchedule(templateId: string, entry: Y.Map<unknown>): Schedule | null {
  const repeat = entry.get("repeat");
  const from = entry.get("from");
  const lastDone = entry.get("lastDone");
  const weekdays = entry.get("weekdays");
  const monthDay = entry.get("monthDay");
  const target = readTarget(entry);
  if (repeat !== "day" && repeat !== "week" && repeat !== "month") return null;
  if (typeof from !== "string" || !DAY.test(from) || !target) return null;
  const days = Array.isArray(weekdays)
    ? weekdays.filter((day): day is number => Number.isInteger(day) && day >= 1 && day <= 7)
    : [];
  return {
    templateId,
    repeat,
    weekdays: [...new Set(days)].sort((a, b) => a - b),
    monthDay: Number.isInteger(monthDay) ? Math.min(31, Math.max(1, monthDay as number)) : 1,
    target,
    from,
    lastDone: typeof lastDone === "string" && DAY.test(lastDone) ? lastDone : null,
  };
}

/** Every valid schedule of the workspace; broken entries (another version) are left alone. */
export function readSchedules(doc: Y.Doc): Schedule[] {
  const result: Schedule[] = [];
  schedulesMap(doc).forEach((entry, templateId) => {
    const schedule = entry instanceof Y.Map ? readSchedule(templateId, entry) : null;
    if (schedule) result.push(schedule);
  });
  return result.sort((a, b) => (a.templateId < b.templateId ? -1 : 1));
}

/**
 * Sets the schedule of a template (null removes it). A new one starts today; a changed one keeps
 * its start and the days handled, so changing it never makes past days again.
 */
export function setSchedule(
  doc: Y.Doc,
  templateId: string,
  settings: ScheduleSettings | null,
  today: string,
): void {
  const map = schedulesMap(doc);
  doc.transact(() => {
    if (!settings) {
      map.delete(templateId);
      return;
    }
    let entry = map.get(templateId);
    if (!(entry instanceof Y.Map)) {
      entry = new Y.Map<unknown>();
      entry.set("from", today);
      map.set(templateId, entry);
    }
    entry.set("repeat", settings.repeat);
    entry.set(
      "weekdays",
      [...new Set(settings.weekdays)].sort((a, b) => a - b),
    );
    entry.set("monthDay", settings.monthDay);
    entry.set("target", settings.target.kind);
    if (settings.target.kind === "page") {
      entry.set("parentId", settings.target.parentId);
      entry.delete("collectionId");
    } else {
      entry.set("collectionId", settings.target.collectionId);
      entry.delete("parentId");
    }
  });
}

/** Notes that `day` was handled; never goes back (two devices: the later day counts). */
/** Removes the schedules of templates deleted for good: a schedule belongs to its template. */
export function removeSchedules(doc: Y.Doc, templateIds: Iterable<string>): void {
  const map = schedulesMap(doc);
  doc.transact(() => {
    for (const id of templateIds) if (map.has(id)) map.delete(id);
  });
}

export function markDone(doc: Y.Doc, templateId: string, day: string): void {
  const entry = schedulesMap(doc).get(templateId);
  if (!(entry instanceof Y.Map)) return;
  const current = entry.get("lastDone");
  if (typeof current === "string" && current >= day) return;
  entry.set("lastDone", day);
}
