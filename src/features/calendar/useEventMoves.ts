// Moving events (M19-2, BH-DND-13): drag one onto another day, or press Alt+arrow keys on a focused
// one; only the date changes, the time of day and the length stay. Moves join a history: the
// workspace calendar has its own (and its own undo keys), a collection's calendar view uses the
// collection's.
import {
  type DragEvent,
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { type CellValue, setRecordValue } from "../../core/ipc";
import { ActionHistory } from "../collections/actionHistory";
import { historyAction } from "../editor/historyKeys";
import { type CalendarEvent, daysBetween, shiftDate } from "./calendarModel";

const EVENT_TYPE = "application/x-notiz-event";

/** Days an Alt+arrow key moves a focused event. */
const KEY_DAYS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

/** Moves in the workspace calendar, for undo while the app runs (one calendar per window). */
export const calendarMoves = new ActionHistory();

export interface DropTarget {
  onDragOver: (drag: DragEvent<HTMLElement>) => void;
  onDragLeave: (drag: DragEvent<HTMLElement>) => void;
  onDrop: (drag: DragEvent<HTMLElement>) => void;
  "data-drop"?: true;
}

/** What makes an event movable; one from a calendar file only gets its key (it is read only). */
export interface Movable {
  draggable: boolean;
  "aria-keyshortcuts"?: string;
  "data-event-key": string;
  onDragStart?: (drag: DragEvent<HTMLElement>) => void;
  onDragEnd?: () => void;
  onKeyDown?: (key: KeyboardEvent<HTMLElement>) => void;
}

interface Options {
  active: boolean;
  history: ActionHistory;
  /** Whether undo and redo keys are handled here (a collection view handles them itself). */
  ownKeys: boolean;
  /** The calendar: keys count only there (or with nothing focused). */
  section: RefObject<HTMLElement | null>;
  /** The events as loaded; a moved one gets the focus back once it shows in its new place. */
  items: readonly CalendarEvent[];
  reload: () => void;
  onError: (failure: unknown) => void;
  unreadable: string;
}

export function useEventMoves({
  active,
  history,
  ownKeys,
  section,
  items,
  reload,
  onError,
  unreadable,
}: Options) {
  const dragged = useRef<{ event: CalendarEvent; from: Date } | null>(null);
  const refocus = useRef<string | null>(null);
  const [dropDay, setDropDay] = useState<number | null>(null);

  useEffect(() => history.subscribe(async () => reload()), [history, reload]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the moved event shows again.
  useEffect(() => {
    const key = refocus.current;
    if (!key) return;
    refocus.current = null;
    section.current?.querySelector<HTMLElement>(`[data-event-key="${CSS.escape(key)}"]`)?.focus();
  }, [items, section]);

  useEffect(() => {
    if (!active || !ownKeys) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const action = historyAction(event);
      if (!action || event.defaultPrevented) return;
      const target = event.target as Node;
      if (target !== document.body && !section.current?.contains(target)) return;
      event.preventDefault();
      history[action]().catch(onError);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active, ownKeys, history, section, onError]);

  const move = useCallback(
    (event: CalendarEvent, days: number) => {
      if (days === 0) return;
      const next = shiftDate(event.value, days, Intl.DateTimeFormat().resolvedOptions().timeZone);
      if (!next) {
        onError(new Error(unreadable));
        return;
      }
      // Undo puts back what the core had before, even if it changed since the calendar loaded.
      const write = (value: CellValue | null) => () =>
        setRecordValue(event.recordId, event.propertyId, value);
      history
        .perform(write(next), (previous) => ({ undo: write(previous), redo: write(next) }))
        .then(reload, onError);
    },
    [history, reload, onError, unreadable],
  );

  const movable = (event: CalendarEvent, day: Date): Movable =>
    event.external
      ? { draggable: false, "data-event-key": event.key }
      : {
          draggable: true,
          "aria-keyshortcuts": "Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown",
          "data-event-key": event.key,
          onDragStart: (drag) => {
            drag.dataTransfer.setData(EVENT_TYPE, event.key);
            drag.dataTransfer.effectAllowed = "move";
            dragged.current = { event, from: day };
          },
          onDragEnd: () => {
            dragged.current = null;
            setDropDay(null);
          },
          onKeyDown: (key) => {
            const days = KEY_DAYS[key.key];
            if (!key.altKey || key.metaKey || key.ctrlKey || days === undefined) return;
            key.preventDefault();
            refocus.current = event.key;
            move(event, days);
          },
        };

  const dropTarget = (day: Date): DropTarget => ({
    ...(dropDay === day.getTime() ? { "data-drop": true } : {}),
    onDragOver: (drag) => {
      if (!drag.dataTransfer.types.includes(EVENT_TYPE)) return;
      drag.preventDefault();
      drag.dataTransfer.dropEffect = "move";
      setDropDay(day.getTime());
    },
    onDragLeave: (drag) => {
      if (!drag.currentTarget.contains(drag.relatedTarget as Node | null)) setDropDay(null);
    },
    onDrop: (drag) => {
      const moving = dragged.current;
      dragged.current = null;
      setDropDay(null);
      if (!moving) return;
      drag.preventDefault();
      move(moving.event, daysBetween(moving.from, day));
    },
  });

  return { movable, dropTarget };
}
