import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  markDone,
  readSchedules,
  removeSchedules,
  type ScheduleSettings,
  setSchedule,
} from "./schedules";

const weekly: ScheduleSettings = {
  repeat: "week",
  weekdays: [4, 1, 1],
  monthDay: 1,
  target: { kind: "page", parentId: "p" },
};

describe("schedules on the workspace document (TPL-04)", () => {
  it("stores a new schedule from today, sorted days of the week without doubles", () => {
    const doc = new Y.Doc();
    setSchedule(doc, "t", weekly, "2026-11-15");
    expect(readSchedules(doc)).toEqual([
      { templateId: "t", ...weekly, weekdays: [1, 4], from: "2026-11-15", lastDone: null },
    ]);
  });

  it("keeps start and the days handled when the schedule changes; null removes it", () => {
    const doc = new Y.Doc();
    setSchedule(doc, "t", weekly, "2026-11-01");
    markDone(doc, "t", "2026-11-12");
    setSchedule(
      doc,
      "t",
      { ...weekly, repeat: "day", target: { kind: "record", collectionId: "c" } },
      "2026-11-15",
    );
    const [schedule] = readSchedules(doc);
    expect(schedule).toMatchObject({
      repeat: "day",
      from: "2026-11-01",
      lastDone: "2026-11-12",
      target: { kind: "record", collectionId: "c" },
    });
    setSchedule(doc, "t", null, "2026-11-15");
    expect(readSchedules(doc)).toEqual([]);
  });

  it("never moves the last day handled back, also when two devices merge", () => {
    const one = new Y.Doc();
    setSchedule(one, "t", weekly, "2026-11-01");
    const two = new Y.Doc();
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    markDone(one, "t", "2026-11-12");
    markDone(one, "t", "2026-11-05");
    expect(readSchedules(one)[0]?.lastDone).toBe("2026-11-12");
    // The other device changes the schedule meanwhile: both changes stay.
    setSchedule(two, "t", { ...weekly, weekdays: [5] }, "2026-11-15");
    Y.applyUpdate(one, Y.encodeStateAsUpdate(two));
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    expect(readSchedules(two)[0]).toMatchObject({ weekdays: [5], lastDone: "2026-11-12" });
  });

  it("ignores done days for a schedule that is gone, and broken entries", () => {
    const doc = new Y.Doc();
    markDone(doc, "missing", "2026-11-15");
    const broken = new Y.Map<unknown>();
    broken.set("repeat", "hourly");
    broken.set("from", "2026-11-15");
    broken.set("target", "page");
    doc.getMap("schedules").set("x", broken);
    expect(readSchedules(doc)).toEqual([]);
  });

  it("removes the schedules of templates deleted for good, and only those", () => {
    const doc = new Y.Doc();
    setSchedule(doc, "a", weekly, "2026-11-16");
    setSchedule(doc, "b", weekly, "2026-11-16");
    removeSchedules(doc, ["a", "page-without-schedule"]);
    expect(readSchedules(doc).map((schedule) => schedule.templateId)).toEqual(["b"]);
  });
});
