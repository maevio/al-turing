// Own events are records of a collection (D-93): made with the first event, with a time and a place
// property; the workspace remembers which collection it is, so renaming or moving it changes nothing.
import { type CellValue, createRecords, refreshCollection, setRecordValue } from "../../core/ipc";
import { documents } from "../../core/ydoc";
import { addProperty, initCollection, properties, setPropertyConfig } from "../collections/schema";
import type { CalendarSetup } from "../workspace/tree";
import type { WorkspaceContextValue } from "../workspace/WorkspaceProvider";

export interface CollectionNames {
  title: string;
  time: string;
  place: string;
}

/** The collection for own events, made (or repaired, if its properties were deleted) when needed. */
export async function ensureEventsCollection(
  workspace: Pick<
    WorkspaceContextValue,
    "calendarSetup" | "setCalendarSetup" | "visibleIds" | "createPage"
  >,
  names: CollectionNames,
): Promise<CalendarSetup> {
  const known = workspace.calendarSetup;
  const collectionId =
    known && workspace.visibleIds.has(known.collectionId)
      ? known.collectionId
      : await workspace.createPage(null, { kind: "database", title: names.title, open: false });
  const doc = await documents.acquire(collectionId);
  let setup: CalendarSetup;
  try {
    initCollection(doc);
    const present = properties(doc);
    const has = (id: string | undefined, type: string) =>
      id !== undefined && present.some((property) => property.id === id && property.type === type);
    const addTime = () => {
      const id = addProperty(doc, names.time, "date");
      // Events have a time of day and an end (DB-09); whole-day events stay days (G6).
      setPropertyConfig(doc, id, "withTime", true);
      setPropertyConfig(doc, id, "range", true);
      return id;
    };
    setup = {
      collectionId,
      timePropertyId:
        known?.collectionId === collectionId && has(known.timePropertyId, "date")
          ? known.timePropertyId
          : addTime(),
      placePropertyId:
        known?.collectionId === collectionId && has(known.placePropertyId, "text")
          ? known.placePropertyId
          : addProperty(doc, names.place, "text"),
    };
  } finally {
    await documents.release(collectionId);
  }
  await refreshCollection(collectionId);
  if (
    known?.collectionId !== setup.collectionId ||
    known.timePropertyId !== setup.timePropertyId ||
    known.placePropertyId !== setup.placePropertyId
  ) {
    workspace.setCalendarSetup(setup);
  }
  return setup;
}

export interface NewEvent {
  title: string;
  time: Extract<CellValue, { t: "date" }>;
  place: string;
}

/** Adds an event as a record; returns its id. */
export async function createEvent(setup: CalendarSetup, event: NewEvent): Promise<string> {
  const [record] = await createRecords(setup.collectionId, [event.title]);
  if (!record) throw new Error("no record was made");
  await setRecordValue(record.id, setup.timePropertyId, event.time);
  if (event.place.trim()) {
    await setRecordValue(record.id, setup.placePropertyId, { t: "text", v: event.place.trim() });
  }
  return record.id;
}
