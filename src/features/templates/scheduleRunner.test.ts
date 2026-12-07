import { describe, expect, it } from "vitest";
import type { RecordRow } from "../../core/ipc";
import type { Schedule } from "../workspace/schedules";
import type { PageRecord } from "../workspace/tree";
import { type RunEnvironment, runSchedules } from "./scheduleRunner";

const template = { id: "t", title: "Woche", template: true } as PageRecord;
const recordTemplate = { id: "r", collectionId: "c", title: "Aufgabe" } as RecordRow;

const schedule = (change: Partial<Schedule>): Schedule => ({
  templateId: "t",
  repeat: "day",
  weekdays: [],
  monthDay: 1,
  target: { kind: "page", parentId: "parent" },
  from: "2026-11-13",
  lastDone: null,
  ...change,
});

/** An environment that writes down what happens, in order. */
function environment(change: Partial<RunEnvironment> = {}) {
  const log: string[] = [];
  const marks = new Set<string>();
  const env: RunEnvironment = {
    schedules: [schedule({})],
    today: "2026-11-15",
    pageTemplate: () => ({ kind: "ready", template }),
    recordTemplate: async () => ({ kind: "ready", template: recordTemplate }),
    inTree: () => true,
    hasMark: (mark) => marks.has(mark),
    makePage: async (made, parentId, day, mark) => {
      marks.add(mark);
      log.push(`page ${made.id} ${parentId} ${day}`);
    },
    makeRecord: async (made, day) => {
      log.push(`record ${made.id} ${day}`);
    },
    done: (templateId, day) => log.push(`done ${templateId} ${day}`),
    ...change,
  };
  return { env, log, marks };
}

describe("running schedules (TPL-04)", () => {
  it("makes missed days oldest first and notes each day only after it was made", async () => {
    const { env, log } = environment();
    const result = await runSchedules(env);
    expect(log).toEqual([
      "page t parent 2026-11-13",
      "done t 2026-11-13",
      "page t parent 2026-11-14",
      "done t 2026-11-14",
      "page t parent 2026-11-15",
      "done t 2026-11-15",
    ]);
    expect(result).toEqual({ made: 3, skipped: false, failures: [] });
  });

  it("does not make a day twice when a page already carries its mark", async () => {
    const { env, log, marks } = environment();
    marks.add("t/2026-11-14");
    const result = await runSchedules(env);
    expect(log).not.toContain("page t parent 2026-11-14");
    expect(log).toContain("done t 2026-11-14");
    expect(result.made).toBe(2);
  });

  it("puts pages at the top when the parent is no longer in the tree", async () => {
    const { env, log } = environment({
      schedules: [schedule({ lastDone: "2026-11-14" })],
      inTree: () => false,
    });
    await runSchedules(env);
    expect(log[0]).toBe("page t null 2026-11-15");
  });

  it("lets a schedule rest while its template is in the trash: its days pass unmade", async () => {
    const { env, log } = environment({ pageTemplate: () => ({ kind: "resting" }) });
    const result = await runSchedules(env);
    expect(log).toEqual(["done t 2026-11-15"]);
    expect(result.made).toBe(0);
  });

  it("waits, touching nothing, while the template is not known", async () => {
    const { env, log } = environment({ pageTemplate: () => ({ kind: "unknown" }) });
    await runSchedules(env);
    expect(log).toEqual([]);
  });

  it("makes records into the collection of a record template", async () => {
    const { env, log } = environment({
      schedules: [
        schedule({
          templateId: "r",
          target: { kind: "record", collectionId: "c" },
          lastDone: "2026-11-14",
        }),
      ],
    });
    await runSchedules(env);
    expect(log).toEqual(["record r 2026-11-15", "done r 2026-11-15"]);
  });

  it("stops a failing schedule at that day, and still runs the others", async () => {
    const { env, log } = environment({
      schedules: [
        schedule({}),
        schedule({
          templateId: "r",
          target: { kind: "record", collectionId: "c" },
          lastDone: "2026-11-14",
        }),
      ],
      makePage: async (_made, _parentId, day) => {
        if (day === "2026-11-14") throw new Error("disk full");
        log.push(`page ${day}`);
      },
    });
    const result = await runSchedules(env);
    expect(log).toEqual([
      "page 2026-11-13",
      "done t 2026-11-13",
      "record r 2026-11-15",
      "done r 2026-11-15",
    ]);
    expect(result).toEqual({ made: 2, skipped: false, failures: ["disk full"] });
  });

  it("reports when older missed days were left out", async () => {
    const { env } = environment({ schedules: [schedule({ from: "2026-01-01" })] });
    const result = await runSchedules(env);
    expect(result.made).toBe(31);
    expect(result.skipped).toBe(true);
  });
});
