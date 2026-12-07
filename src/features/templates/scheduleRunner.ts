// Works through the schedules of templates (TPL-04, D-112): every due day is made, missed ones
// first, oldest first. A day counts as handled only after its page or record exists, so a crash in
// between makes it again rather than losing it; a page already marked with the day (made on
// another device, or before such a crash) is not made twice.
import type { RecordRow } from "../../core/ipc";
import type { Schedule } from "../workspace/schedules";
import type { PageRecord } from "../workspace/tree";
import { dueDays, scheduleMark } from "./schedule";

/** A template that can be used, one that rests (in the trash), or none known (yet). */
export type Found<T> = { kind: "ready"; template: T } | { kind: "resting" } | { kind: "unknown" };

export interface RunEnvironment {
  schedules: Schedule[];
  today: string;
  pageTemplate: (id: string) => Found<PageRecord>;
  recordTemplate: (collectionId: string, id: string) => Promise<Found<RecordRow>>;
  /** Whether the parent page is in the tree; otherwise new pages go to the top. */
  inTree: (pageId: string) => boolean;
  /** Whether a page (also one in the trash) carries this mark. */
  hasMark: (mark: string) => boolean;
  makePage: (
    template: PageRecord,
    parentId: string | null,
    day: string,
    mark: string,
  ) => Promise<unknown>;
  makeRecord: (template: RecordRow, day: string) => Promise<unknown>;
  done: (templateId: string, day: string) => void;
}

export interface RunResult {
  made: number;
  /** Older missed days were left out (more than MAX_CATCH_UP). */
  skipped: boolean;
  failures: string[];
}

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

async function runOne(env: RunEnvironment, schedule: Schedule, result: RunResult): Promise<void> {
  const { days, skipped } = dueDays(schedule, env.today);
  if (days.length === 0) return;
  // Not there (yet): wait. In the trash: the schedule rests, and its days pass without anything.
  const settle = <T>(found: Found<T>): T | null => {
    if (found.kind === "resting") env.done(schedule.templateId, env.today);
    return found.kind === "ready" ? found.template : null;
  };
  const target = schedule.target;
  let make: (day: string) => Promise<boolean>;
  if (target.kind === "page") {
    const template = settle(env.pageTemplate(schedule.templateId));
    if (!template) return;
    const parentId = target.parentId && env.inTree(target.parentId) ? target.parentId : null;
    make = async (day) => {
      const mark = scheduleMark(schedule.templateId, day);
      if (env.hasMark(mark)) return false;
      await env.makePage(template, parentId, day, mark);
      return true;
    };
  } else {
    const template = settle(await env.recordTemplate(target.collectionId, schedule.templateId));
    if (!template) return;
    make = async (day) => {
      await env.makeRecord(template, day);
      return true;
    };
  }
  if (skipped) result.skipped = true;
  for (const day of days) {
    if (await make(day)) result.made++;
    env.done(schedule.templateId, day);
  }
}

/** Makes what is due; a schedule that fails stops at that day and is tried again next time. */
export async function runSchedules(env: RunEnvironment): Promise<RunResult> {
  const result: RunResult = { made: 0, skipped: false, failures: [] };
  for (const schedule of env.schedules) {
    try {
      await runOne(env, schedule, result);
    } catch (error) {
      result.failures.push(messageOf(error));
    }
  }
  return result;
}
