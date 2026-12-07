// The calendar view of a collection (DB-21, M19-3): its records by one date property, as a month or a
// week; the view's filters apply. Dragging moves the date (BH-DND-13) in the collection's history, so
// the usual undo of the page takes it back; a double click on a day adds a record there; a click opens
// a record beside the view.
import { Select, Text } from "@mantine/core";
import { useCallback, useEffect, useRef, useState } from "react";
import type * as Y from "yjs";
import { queryView, setRecordValue, trashRecords, type ViewFilter } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { useWeekStart } from "../../ui/weekStart";
import type { ActionHistory } from "../collections/actionHistory";
import { makeRecord } from "../collections/recordTemplates";
import type { Property } from "../collections/schema";
import { setCalendarMode, setCalendarProperty, type ViewState } from "../collections/view";
import { viewQueryFilters } from "../collections/viewSearch";
import { CalendarBody } from "./CalendarBody";
import { CalendarHeader } from "./CalendarHeader";
import classes from "./calendar.module.css";
import { addDays, type CalendarEvent, startOfDay, toEvent, windowOf } from "./calendarModel";
import { messageOf, tinted } from "./parts";
import { useEventMoves } from "./useEventMoves";

/** Records loaded at most for one month or week; more ask for a filter. */
const LIMIT = 2000;
/** Days before the shown time in which an event still going on can start (as in the core). */
const LOOKBACK_DAYS = 366;
const MODES = ["month", "week"] as const;
const OWN_COLOR = tinted("var(--bw-accent-soft)");

const pad = (value: number) => String(value).padStart(2, "0");
const dayText = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

interface Props {
  collectionId: string;
  collectionTitle: string;
  doc: Y.Doc;
  columns: Property[];
  viewId: string;
  view: ViewState;
  history: ActionHistory;
  active: boolean;
  /** Opens a record beside the view; a new one with its title ready for typing. */
  onOpen: (recordId: string, created?: boolean) => void;
  /** Counts changes made elsewhere on the page (the record beside the view): then load again. */
  changes: number;
  /** The words typed into the search of the view (DB-35). */
  search: string;
}

export function CollectionCalendar({
  collectionId,
  collectionTitle,
  doc,
  columns,
  viewId,
  view,
  history,
  active,
  onOpen,
  changes,
  search,
}: Props) {
  const { t, language } = useI18n();
  const section = useRef<HTMLElement>(null);
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [items, setItems] = useState<CalendarEvent[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [cut, setCut] = useState(false);
  const [asked, setAsked] = useState(0);
  const dates = columns.filter((column) => column.type === "date");
  const property = dates.find((column) => column.id === view.calendarProperty) ?? dates[0] ?? null;
  const propertyId = property?.id ?? null;
  const propertyName = property?.name ?? "";
  const mode = view.calendarMode;
  const weekStart = useWeekStart();
  const { from, to } = windowOf(mode, anchor, weekStart);
  const filters = viewQueryFilters(view, columns, search, new Date(), weekStart);
  const filterKey = JSON.stringify(filters);

  // biome-ignore lint/correctness/useExhaustiveDependencies: filters count by their content; `asked` and `changes` ask again.
  useEffect(() => {
    if (!propertyId) return;
    let live = true;
    const shown: ViewFilter = {
      field: propertyId,
      op: "dateRange",
      from: dayText(addDays(from, -LOOKBACK_DAYS)),
      until: dayText(to),
    };
    // Latest first: if the limit cuts, it cuts long-past starts, not the shown time.
    const query = {
      sorts: [{ field: propertyId, descending: true }],
      filters: [...filters, shown],
      trashed: false,
    };
    queryView(collectionId, query, 0, LIMIT).then(
      (page) => {
        if (!live) return;
        setCut(page.total > LIMIT);
        setItems(
          page.rows.flatMap((row) => {
            const value = row.values[propertyId];
            if (value?.t !== "date") return [];
            const event = toEvent({
              recordId: row.id,
              collectionId,
              collectionTitle,
              propertyId,
              propertyName,
              title: row.title,
              start: value.start,
              end: value.end ?? null,
              tz: value.tz ?? null,
            });
            return event ? [event] : [];
          }),
        );
        setProblem(null);
      },
      (error: unknown) =>
        live && setProblem(t("calendar.loadFailed", { message: messageOf(error) })),
    );
    return () => {
      live = false;
    };
  }, [
    collectionId,
    collectionTitle,
    propertyId,
    propertyName,
    from.getTime(),
    to.getTime(),
    filterKey,
    asked,
    changes,
    t,
  ]);

  const reload = useCallback(() => setAsked((count) => count + 1), []);
  const moveFailed = useCallback(
    (error: unknown) => setProblem(t("calendar.moveFailed", { message: messageOf(error) })),
    [t],
  );
  const { movable, dropTarget } = useEventMoves({
    active,
    history,
    ownKeys: false,
    section,
    items,
    reload,
    onError: moveFailed,
    unreadable: t("calendar.unreadable"),
  });

  if (!propertyId) {
    return <Text c="var(--bw-text-muted)">{t("collection.calendar.noProperty")}</Text>;
  }

  /** A record on that day, opened beside the view to give it a title; undo puts it in the trash. */
  const addOn = (day: Date) => {
    let created: string | null = null;
    history
      .perform(
        async () => {
          const record = await makeRecord(collectionId, doc, language);
          if (!record) return;
          created = record.id;
          await setRecordValue(record.id, propertyId, { t: "date", start: dayText(day) });
        },
        () => {
          const ids = created ? [created] : [];
          return { undo: () => trashRecords(ids, true), redo: () => trashRecords(ids, false) };
        },
      )
      .then(
        () => {
          reload();
          if (created) onOpen(created, true);
        },
        (error: unknown) => setProblem(t("calendar.createFailed", { message: messageOf(error) })),
      );
  };

  return (
    <section
      ref={section}
      className={classes.calendar}
      data-in-collection
      aria-label={t("collection.calendar.label")}
    >
      <CalendarHeader
        mode={mode}
        modes={MODES}
        anchor={anchor}
        onAnchor={setAnchor}
        onMode={(next) => next !== "list" && setCalendarMode(doc, next, viewId)}
        heading="h2"
      >
        <Select
          size="xs"
          w={150}
          aria-label={t("collection.calendar.dateFrom")}
          value={propertyId}
          allowDeselect={false}
          onChange={(value) => value && setCalendarProperty(doc, value, viewId)}
          data={dates.map((column) => ({ value: column.id, label: column.name }))}
        />
      </CalendarHeader>
      {cut && (
        <Text size="sm" c="var(--bw-text-muted)">
          {t("collection.calendar.tooMany", { count: LIMIT })}
        </Text>
      )}
      {problem && (
        <Text size="sm" role="alert" c="var(--bw-danger)">
          {problem}
        </Text>
      )}
      <CalendarBody
        mode={mode}
        anchor={anchor}
        events={items}
        tint={() => OWN_COLOR}
        movable={movable}
        dropTarget={dropTarget}
        onOpen={(event) => onOpen(event.recordId)}
        onNew={addOn}
      />
    </section>
  );
}
