// The outline of a page (NAV-17): its headings as a list one jumps from, the one the reader is in marked
// with the head (docs/DESIGN.md §4). With room beside the text it stands in the margin and a button in
// the bar above shows or hides it (remembered on this device); in a narrower window the same button
// opens it as a menu. It appears from two headings on – a single one needs no list.
import { ActionIcon, Popover, Tooltip } from "@mantine/core";
import { ListTree } from "lucide-react";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type * as Y from "yjs";
import { CONTENT_FRAGMENT } from "../../core/ydoc/pageFormat";
import { useI18n } from "../../i18n/I18nProvider";
import { pageWidthPx, useEditorText } from "../../ui/editorText";
import { layout } from "../../ui/tokens";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import {
  currentEntry,
  type OutlineEntry,
  outlineOfFragment,
  REVEAL_ROOT_EVENT,
  readingLine,
  sameOutline,
} from "./outline";
import classes from "./PageView.module.css";

const HIDDEN_KEY = "ui.outline.hidden";
/** How long typing may go on before the list follows: it is read from the whole document. */
const SETTLE_MS = 250;
/** How far below the top of the view a heading counts as passed, and where a jump puts it. */
const READING_LINE_PX = 96;
const JUMP_MARGIN_PX = 24;
/** How long a jump may take to arrive; meanwhile the entry jumped to stays marked. */
const JUMP_MS = 1000;
/** How many frames a jump waits for the read view of a very large page to build the heading. */
const REVEAL_FRAMES = 30;

function loadHidden(): boolean {
  try {
    return globalThis.localStorage?.getItem(HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

function saveHidden(hidden: boolean): void {
  try {
    globalThis.localStorage?.setItem(HIDDEN_KEY, hidden ? "1" : "0");
  } catch {
    // Without storage the outline simply shows again next time.
  }
}

/** The headings of the page, following its changes; only while the page is the visible one. */
function useEntries(doc: Y.Doc | null, active: boolean): OutlineEntry[] {
  const { t } = useI18n();
  const { pages } = useWorkspace();
  const [entries, setEntries] = useState<OutlineEntry[]>([]);
  useEffect(() => {
    if (!doc) {
      setEntries((previous) => (previous.length === 0 ? previous : []));
      return;
    }
    if (!active) return;
    const fragment = doc.getXmlFragment(CONTENT_FRAGMENT);
    const titleOf = (pageId: string) => pages.get(pageId)?.title || t("sidebar.untitled");
    // Typing in a paragraph leaves the list as it is: no new drawing of the page for it.
    const read = () => {
      const next = outlineOfFragment(fragment, titleOf);
      setEntries((previous) => (sameOutline(previous, next) ? previous : next));
    };
    read();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const changed = () => {
      clearTimeout(timer);
      timer = setTimeout(read, SETTLE_MS);
    };
    fragment.observeDeep(changed);
    return () => {
      clearTimeout(timer);
      fragment.unobserveDeep(changed);
    };
  }, [doc, active, pages, t]);
  return entries;
}

const blockOf = (root: HTMLElement | null, id: string) =>
  root?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`) ?? null;

const scrollerOf = (root: HTMLElement | null) =>
  root?.closest<HTMLElement>("[data-scroll-container]") ?? null;

/** The place of the first top-level block the read view of a very large page has built, if shown. */
function firstBuilt(root: HTMLElement | null): number | null {
  let first: number | null = null;
  const rows = root?.querySelectorAll<HTMLElement>("[data-read-view] .bn-editor > [data-index]");
  for (const row of rows ?? []) {
    const place = Number(row.dataset.index);
    if (first === null || place < first) first = place;
  }
  return first;
}

interface Pin {
  id: string;
  /** Where the jump scrolls to, within what the view can scroll. */
  target: number;
  /** Until when the jump may still be on its way. */
  until: number;
}

/** Which entry the reader is in, following the scrolling of the view. */
function useCurrent(entries: OutlineEntry[], root: RefObject<HTMLElement | null>, active: boolean) {
  const [current, setCurrent] = useState(-1);
  // A jump marks its entry until the reader scrolls on, even when the page ends before that heading
  // can reach the reading line: an entry one chose should not look missed.
  const pinned = useRef<Pin | null>(null);
  // Blocks once found are kept: looking each heading up anew in a large page on every frame of
  // scrolling would cost. The editor may replace a block's element, so each is checked before use.
  const found = useRef(new Map<string, HTMLElement>());
  const elementOf = useCallback(
    (id: string) => {
      const known = found.current.get(id);
      if (known?.isConnected && known.dataset.id === id) return known;
      const block = blockOf(root.current, id);
      if (block) found.current.set(id, block);
      else found.current.delete(id);
      return block;
    },
    [root],
  );
  useEffect(() => {
    const ids = new Set(entries.map((entry) => entry.id));
    for (const id of found.current.keys()) if (!ids.has(id)) found.current.delete(id);
  }, [entries]);

  const measure = useCallback(() => {
    const scroller = scrollerOf(root.current);
    if (!scroller) return;
    const pin = pinned.current;
    if (pin) {
      const at = entries.findIndex((entry) => entry.id === pin.id);
      const arrived = Math.abs(scroller.scrollTop - pin.target) <= 2;
      if (at >= 0 && (arrived || performance.now() < pin.until)) {
        setCurrent(at);
        return;
      }
      pinned.current = null;
    }
    const view = scroller.getBoundingClientRect();
    let first: number | null | undefined;
    const tops = entries.map((entry) => {
      const block = elementOf(entry.id);
      if (!block) {
        // Not built by the read view of a very large page: passed if its block lies above the built
        // ones (looked up once, and only then), otherwise still ahead.
        if (first === undefined) first = firstBuilt(root.current);
        return first !== null && entry.root < first ? Number.NEGATIVE_INFINITY : null;
      }
      const box = block.getBoundingClientRect();
      return box.height > 0 ? box.top - view.top : null;
    });
    const range = scroller.scrollHeight - scroller.clientHeight;
    setCurrent(
      currentEntry(tops, readingLine(scroller.scrollTop, range, view.height, READING_LINE_PX)),
    );
  }, [entries, root, elementOf]);
  const latest = useRef(measure);
  useEffect(() => {
    latest.current = measure;
  }, [measure]);

  useEffect(() => {
    const scroller = scrollerOf(root.current);
    if (!active || !scroller) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    onScroll();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    // Blocks that grow or shrink (an opened toggle, a loaded image) move the headings, too.
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(onScroll);
    if (root.current) resized?.observe(root.current);
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", onScroll);
      resized?.disconnect();
    };
  }, [active, measure, root]);

  const jump = (entry: OutlineEntry, revealed = false) => {
    const scroller = scrollerOf(root.current);
    const block = elementOf(entry.id);
    if (!scroller) return;
    if (!block) {
      if (!revealed) reveal(entry);
      return;
    }
    // A heading inside a closed toggle has no place on the page to go to.
    if (block.getClientRects().length === 0) return;
    const range = scroller.scrollHeight - scroller.clientHeight;
    const top =
      scroller.scrollTop +
      block.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top -
      JUMP_MARGIN_PX;
    const target = Math.min(Math.max(0, top), range);
    pinned.current = { id: entry.id, target, until: performance.now() + JUMP_MS };
    const still = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    scroller.scrollTo({ top: target, behavior: still ? "auto" : "smooth" });
    setCurrent(entries.indexOf(entry));
    // Stopped on the way by the reader: the mark follows the view again once the jump's time is up.
    setTimeout(() => latest.current(), JUMP_MS + 50);
  };
  // The read view of a very large page builds only the blocks on screen (D-88): it first shows the
  // heading's block, and the jump follows as soon as the heading is there.
  const reveal = (entry: OutlineEntry) => {
    const readView = root.current?.querySelector("[data-read-view]");
    if (!readView) return;
    readView.dispatchEvent(new CustomEvent(REVEAL_ROOT_EVENT, { detail: entry.root }));
    let frames = REVEAL_FRAMES;
    const follow = () => {
      if (elementOf(entry.id)) jump(entry, true);
      else if (--frames > 0) requestAnimationFrame(follow);
    };
    requestAnimationFrame(follow);
  };
  return { current, jump };
}

/**
 * Whether there is room for the outline beside the text: the text keeps its width and moves left
 * until both margins are wide enough to keep it centered (PageView.module.css).
 */
function useRoomBeside(frame: RefObject<HTMLElement | null>): boolean {
  // The text runs as wide as chosen on this device (D-134); across the full width no room is left.
  const { width } = useEditorText();
  const [room, setRoom] = useState(false);
  useEffect(() => {
    const element = frame.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const needed = pageWidthPx(width) + Number.parseInt(layout.outlineWidth, 10);
    const observer = new ResizeObserver(([entry]) =>
      setRoom((entry?.contentRect.width ?? 0) >= needed),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [frame, width]);
  return room;
}

export interface PageOutlineState {
  entries: OutlineEntry[];
  current: number;
  /** The margin has room: the outline stands there unless hidden. */
  beside: boolean;
  hidden: boolean;
  setHidden: (hidden: boolean) => void;
  jump: (entry: OutlineEntry) => void;
}

export function usePageOutline(
  doc: Y.Doc | null,
  active: boolean,
  frame: RefObject<HTMLElement | null>,
  root: RefObject<HTMLElement | null>,
): PageOutlineState {
  const entries = useEntries(doc, active);
  const { current, jump } = useCurrent(entries, root, active);
  const beside = useRoomBeside(frame);
  const [hidden, setHiddenState] = useState(loadHidden);
  const setHidden = (next: boolean) => {
    saveHidden(next);
    setHiddenState(next);
  };
  return { entries, current, beside, hidden, setHidden, jump };
}

/** Whether the outline stands beside the text right now. */
export function standsBeside(outline: PageOutlineState): boolean {
  return outline.entries.length >= 2 && outline.beside && !outline.hidden;
}

function OutlineList({ outline, onJump }: { outline: PageOutlineState; onJump?: () => void }) {
  const { t } = useI18n();
  return (
    <ol className={classes.outlineList}>
      {outline.entries.map((entry, at) => (
        <li key={entry.id}>
          <button
            type="button"
            className={classes.outlineEntry}
            data-depth={entry.depth}
            aria-current={at === outline.current ? "location" : undefined}
            onClick={() => {
              outline.jump(entry);
              onJump?.();
            }}
          >
            <span className={classes.outlineText}>{entry.text || t("outline.emptyHeading")}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** The outline in the margin beside the text, when there is room and it is not hidden. */
export function OutlinePanel({ outline }: { outline: PageOutlineState }) {
  const { t } = useI18n();
  if (!standsBeside(outline)) return null;
  return (
    <aside className={classes.outlineColumn}>
      <nav className={classes.outline} aria-label={t("outline.label")}>
        <div className={classes.outlineHeading}>{t("outline.label")}</div>
        <OutlineList outline={outline} />
      </nav>
    </aside>
  );
}

/** The button in the bar above the page: shows or hides the margin, or opens the list as a menu. */
export function OutlineButton({ outline }: { outline: PageOutlineState }) {
  const { t } = useI18n();
  const [opened, setOpened] = useState(false);
  // A menu left open while the window grew or headings went away stays closed when it could return.
  const noMenu = outline.beside || outline.entries.length < 2;
  useEffect(() => {
    if (noMenu) setOpened(false);
  }, [noMenu]);
  if (outline.entries.length < 2) return null;
  if (outline.beside) {
    const label = outline.hidden ? t("outline.show") : t("outline.hide");
    return (
      <Tooltip label={label}>
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label={t("outline.label")}
          aria-pressed={!outline.hidden}
          onClick={() => outline.setHidden(!outline.hidden)}
        >
          <ListTree size={16} />
        </ActionIcon>
      </Tooltip>
    );
  }
  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      position="bottom-end"
      width={layout.outlineWidth}
      withinPortal
      shadow="md"
    >
      <Popover.Target>
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label={t("outline.label")}
          aria-expanded={opened}
          onClick={() => setOpened(!opened)}
        >
          <ListTree size={16} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown className={classes.outlineMenu}>
        <nav aria-label={t("outline.label")}>
          <OutlineList outline={outline} onJump={() => setOpened(false)} />
        </nav>
      </Popover.Dropdown>
    </Popover>
  );
}
