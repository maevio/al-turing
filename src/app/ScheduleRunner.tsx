// Runs the schedules of templates (TPL-04, D-112) once the workspace is loaded, when a schedule is
// set or changed, and when the day changes (looked at every minute and when the window shows
// again, e.g. after the computer slept). A notice says what was made. It lives here because it
// brings page templates and record templates (features/collections) together.
import { useEffect, useRef, useState } from "react";
import { recordTemplates } from "../core/ipc";
import { announceRecordsChanged } from "../features/collections/recordEvents";
import { recordFromTemplate } from "../features/collections/recordTemplates";
import { dayKey } from "../features/templates/dailyNote";
import { fillPlaceholders } from "../features/templates/placeholders";
import { MAX_CATCH_UP, parseDay } from "../features/templates/schedule";
import { type RunEnvironment, runSchedules } from "../features/templates/scheduleRunner";
import { pageFromTemplate } from "../features/templates/templateActions";
import { useWorkspace } from "../features/workspace/WorkspaceProvider";
import { useI18n } from "../i18n/I18nProvider";
import { showNotice } from "../ui/notice";

/** The day at the current time of day: placeholders show the day, {{uhrzeit}} the moment. */
function momentOf(day: string): Date {
  const now = new Date();
  const moment = parseDay(day);
  moment.setHours(now.getHours(), now.getMinutes(), now.getSeconds());
  return moment;
}

export function ScheduleRunner() {
  const { t, language } = useI18n();
  const workspace = useWorkspace();
  // A run spans several renders; each step reads the newest state.
  const latest = useRef({ workspace, t, language });
  latest.current = { workspace, t, language };
  const [today, setToday] = useState(() => dayKey(new Date()));
  // Asked again during a run: the next run starts after a render, so it sees what this one made.
  const [again, setAgain] = useState(0);
  const running = useRef(false);
  const wanted = useRef(false);

  useEffect(() => {
    const look = () => setToday(dayKey(new Date()));
    const timer = window.setInterval(look, 60_000);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);

  const ready = workspace.status.kind === "ready";
  // What a run depends on; the days handled are left out, or every run would start the next.
  const settings = workspace.schedules
    .map((schedule) =>
      [
        schedule.templateId,
        schedule.repeat,
        schedule.weekdays.join(","),
        schedule.monthDay,
        JSON.stringify(schedule.target),
      ].join("|"),
    )
    .join(";");

  // biome-ignore lint/correctness/useExhaustiveDependencies: day, settings and `again` are what start a run.
  useEffect(() => {
    if (!ready) return;
    if (running.current) {
      wanted.current = true;
      return;
    }
    running.current = true;
    const { workspace: current, t: translate, language: lang } = latest.current;
    const environment: RunEnvironment = {
      schedules: current.schedules,
      today: dayKey(new Date()),
      pageTemplate: (id) => {
        const page = current.pages.get(id);
        if (!page?.template) return { kind: "unknown" };
        return page.trashedAt === null ? { kind: "ready", template: page } : { kind: "resting" };
      },
      recordTemplate: async (collectionId, id) => {
        if (!current.pages.has(collectionId)) return { kind: "unknown" };
        // A collection in the trash or the archive rests, and so do its schedules (NAV-27).
        if (!current.treeIds.has(collectionId)) return { kind: "resting" };
        const template = (await recordTemplates(collectionId)).find((row) => row.id === id);
        return template ? { kind: "ready", template } : { kind: "resting" };
      },
      inTree: (pageId) => current.treeIds.has(pageId),
      hasMark: (mark) => {
        for (const page of current.pages.values()) if (page.scheduled === mark) return true;
        return false;
      },
      makePage: (template, parentId, day, mark) =>
        pageFromTemplate(current, template, {
          parentId,
          // The newest first, as in the journal.
          index: 0,
          open: false,
          change: fillPlaceholders(momentOf(day), lang),
          scheduled: mark,
        }),
      makeRecord: async (template, day) => {
        await recordFromTemplate(template, momentOf(day), lang);
        // An open view of the collection asks again.
        announceRecordsChanged();
      },
      done: (templateId, day) => current.scheduleDone(templateId, day),
    };
    void runSchedules(environment).then((result) => {
      running.current = false;
      if (result.made > 0) {
        const key = result.skipped ? "schedules.madeSkipped" : "schedules.made";
        showNotice(translate(key, { count: String(result.made), max: String(MAX_CATCH_UP) }));
      }
      const [failure] = result.failures;
      if (failure) showNotice(translate("schedules.failed", { message: failure }));
      if (wanted.current) {
        wanted.current = false;
        setAgain((count) => count + 1);
      }
    });
  }, [ready, today, settings, again]);

  return null;
}
