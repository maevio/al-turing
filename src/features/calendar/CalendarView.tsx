// The calendar of the workspace (M19-2, M19-5, D-93): own events, the dates of every collection and
// calendar files, as a month, a week or a list. A click on an event opens its record (its page holds
// the notes for it) – or, for one from a calendar file, shows what it is; dragging an own event to
// another day moves it; a double click on a day, or "Neuer Termin", adds an event to the collection
// for own events.
import { Button, Text } from "@mantine/core";
import { CalendarPlus, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addCalendarFile,
  type CalendarSource,
  calendarItems,
  calendarSources,
  externalEvents,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { useWeekStart } from "../../ui/weekStart";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { CalendarBody } from "./CalendarBody";
import { CalendarHeader, isMode } from "./CalendarHeader";
import classes from "./calendar.module.css";
import {
  type CalendarEvent,
  type CalendarMode,
  fromExternal,
  outsideArchive,
  sourceKey,
  startOfDay,
  toEvent,
  windowOf,
} from "./calendarModel";
import { useHiddenCalendars } from "./calendarPrefs";
import { ExternalEventDialog } from "./ExternalEventDialog";
import { createEvent, ensureEventsCollection } from "./eventsCollection";
import { Legend, type LegendEntry } from "./Legend";
import { NewEventDialog } from "./NewEventDialog";
import { collectionColor, messageOf, tinted } from "./parts";
import { calendarMoves, useEventMoves } from "./useEventMoves";

const MODE_KEY = "ui.calendar.mode";
const MODES: readonly CalendarMode[] = ["month", "week", "list"];

function readStored<T>(key: string, fallback: T, valid: (value: unknown) => value is T): T {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return valid(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function store(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Without storage the calendar just forgets the choice.
  }
}

export function CalendarView({ active }: { active: boolean }) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const section = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<CalendarMode>(() => readStored(MODE_KEY, "month", isMode));
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [loaded, setItems] = useState<CalendarEvent[]>([]);
  const items = useMemo(
    () => outsideArchive(loaded, workspace.archiveOwners),
    [loaded, workspace.archiveOwners],
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [hidden, setHidden] = useHiddenCalendars();
  const [newDay, setNewDay] = useState<Date | null>(null);
  const [details, setDetails] = useState<CalendarEvent | null>(null);
  const [sources, setSources] = useState<CalendarSource[]>([]);
  const [asked, setAsked] = useState(0);
  const { from, to } = windowOf(mode, anchor, useWeekStart());

  // biome-ignore lint/correctness/useExhaustiveDependencies: `asked` asks again after a change here.
  useEffect(() => {
    if (!active) return;
    let live = true;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    Promise.all([
      calendarItems(from.getTime(), to.getTime()),
      externalEvents(from.getTime(), to.getTime(), zone),
      calendarSources(),
    ]).then(
      ([own, outside, known]) => {
        if (!live) return;
        setItems([
          ...own.flatMap((item) => toEvent(item) ?? []),
          ...outside.flatMap((item) => fromExternal(item) ?? []),
        ]);
        setSources(known);
        setProblem(null);
      },
      (error: unknown) =>
        live && setProblem(t("calendar.loadFailed", { message: messageOf(error) })),
    );
    return () => {
      live = false;
    };
  }, [active, from.getTime(), to.getTime(), asked, t]);

  const reload = useCallback(() => setAsked((count) => count + 1), []);
  const moveFailed = useCallback(
    (error: unknown) => setProblem(t("calendar.moveFailed", { message: messageOf(error) })),
    [t],
  );
  const { movable, dropTarget } = useEventMoves({
    active,
    history: calendarMoves,
    ownKeys: true,
    section,
    items,
    reload,
    onError: moveFailed,
    unreadable: t("calendar.unreadable"),
  });

  const ownId = workspace.calendarSetup?.collectionId ?? null;
  // Own events first, then the collections by name, then the calendar files (also without events).
  const entries = useMemo((): LegendEntry[] => {
    const seen = new Map<string, string>();
    for (const item of items) if (!item.external) seen.set(item.collectionId, item.collectionTitle);
    const collections = [...seen]
      .sort(([a, nameA], [b, nameB]) =>
        a === ownId ? -1 : b === ownId ? 1 : nameA.localeCompare(nameB) || (a < b ? -1 : 1),
      )
      .map(([key, name]) => ({ key, name }));
    const files = [...sources]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((source) => ({ key: sourceKey(source.id), name: source.name, source }));
    return [...collections, ...files];
  }, [items, ownId, sources]);
  const colorOf = (collectionId: string) => collectionColor(collectionId, ownId);
  const shown = items.filter((item) => !hidden.includes(item.collectionId));

  const changeMode = (next: CalendarMode) => {
    setMode(next);
    store(MODE_KEY, next);
  };
  const toggle = (collectionId: string) => {
    const next = hidden.includes(collectionId)
      ? hidden.filter((id) => id !== collectionId)
      : [...hidden, collectionId];
    setHidden(next);
  };
  const addFile = () =>
    addCalendarFile().then(
      (source) => source && reload(),
      (error: unknown) => setProblem(t("calendar.addFailed", { message: messageOf(error) })),
    );
  const addEvent = async (event: Parameters<typeof createEvent>[1]) => {
    const setup = await ensureEventsCollection(workspace, {
      title: t("calendar.collectionTitle"),
      time: t("calendar.time"),
      place: t("calendar.place"),
    });
    await createEvent(setup, event);
    reload();
  };

  return (
    <section ref={section} className={classes.calendar} aria-label={t("calendar.title")}>
      <CalendarHeader
        mode={mode}
        modes={MODES}
        anchor={anchor}
        onAnchor={setAnchor}
        onMode={changeMode}
        heading="h1"
      >
        <Button
          variant="default"
          size="compact-sm"
          leftSection={<CalendarPlus size={14} />}
          onClick={() => void addFile()}
        >
          {t("calendar.addFile")}
        </Button>
        <Button
          size="compact-sm"
          leftSection={<Plus size={14} />}
          onClick={() => setNewDay(anchor >= from && anchor < to ? anchor : from)}
        >
          {t("calendar.newEvent")}
        </Button>
      </CalendarHeader>
      <Legend
        entries={entries}
        hidden={hidden}
        colorOf={colorOf}
        onToggle={toggle}
        onChanged={(removedKey) => {
          if (removedKey) setHidden(hidden.filter((key) => key !== removedKey));
          reload();
        }}
        onProblem={setProblem}
      />
      {problem && (
        <Text size="sm" role="alert" c="var(--bw-danger)">
          {problem}
        </Text>
      )}
      <CalendarBody
        mode={mode}
        anchor={anchor}
        events={shown}
        tint={(event) => tinted(colorOf(event.collectionId))}
        movable={movable}
        dropTarget={dropTarget}
        onOpen={(event) => (event.external ? setDetails(event) : workspace.select(event.recordId))}
        onNew={setNewDay}
      />
      <NewEventDialog day={newDay} onClose={() => setNewDay(null)} onCreate={addEvent} />
      <ExternalEventDialog event={details} onClose={() => setDetails(null)} />
    </section>
  );
}
