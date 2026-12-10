// The events still to come (M19-4), for "Anstehend" in the sidebar and later the start page: from
// every collection and calendar file the calendar shows. Asked again when records or calendar files
// change, when the window gets the focus, when the page tree changes, and every minute (past events
// drop off).
import { useEffect, useState } from "react";
import { calendarItems, calendarSourceWrites, externalEvents, recordWrites } from "../../core/ipc";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import {
  addDays,
  type CalendarEvent,
  fromExternal,
  outsideArchive,
  startOfDay,
  toEvent,
  upcoming,
} from "./calendarModel";
import { useHiddenCalendars } from "./calendarPrefs";

/** Changes come in bursts (typing a title, a CSV import): ask once after they settle. */
const SETTLE_MS = 300;

export function useUpcoming(days: number) {
  const workspace = useWorkspace();
  const [hidden] = useHiddenCalendars();
  const [items, setItems] = useState<CalendarEvent[] | null>(null);
  const [asked, setAsked] = useState(0);
  const ready = workspace.status.kind === "ready";

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setAsked((count) => count + 1), SETTLE_MS);
    };
    recordWrites.addEventListener("changed", soon);
    calendarSourceWrites.addEventListener("changed", soon);
    window.addEventListener("focus", soon);
    const minute = setInterval(soon, 60_000);
    return () => {
      clearTimeout(timer);
      clearInterval(minute);
      recordWrites.removeEventListener("changed", soon);
      calendarSourceWrites.removeEventListener("changed", soon);
      window.removeEventListener("focus", soon);
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the tree and `asked` are the moments to ask again.
  useEffect(() => {
    if (!ready) return;
    let live = true;
    const today = startOfDay(new Date());
    const timer = setTimeout(() => {
      const [from, to] = [today.getTime(), addDays(today, days).getTime()];
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      Promise.all([calendarItems(from, to), externalEvents(from, to, zone)]).then(
        ([own, outside]) =>
          live &&
          setItems([
            ...own.flatMap((item) => toEvent(item) ?? []),
            ...outside.flatMap((item) => fromExternal(item) ?? []),
          ]),
        () => live && setItems([]),
      );
    }, SETTLE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [ready, days, asked, workspace.pages]);

  if (items === null) return null;
  return upcoming(
    outsideArchive(items, workspace.archiveOwners).filter(
      (event) => !hidden.includes(event.collectionId),
    ),
    new Date(),
    days,
  );
}
