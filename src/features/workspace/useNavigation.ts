// Which page is open, in which tab (M21-1), each tab with its back/forward history (NAV-08),
// reopening the tabs after a restart (BH-FOC-08) and requests to put the cursor into the page's text
// (BH-FOC-01).
import { useCallback, useEffect, useRef, useState } from "react";
import { step } from "./history";
import {
  activeTab,
  clearPage,
  closeTab,
  cycleTab,
  fromStored,
  initialTabs,
  moveTab,
  openInActive,
  openInNew,
  selectTab,
  stepActive,
  type Tabs,
  toStored,
} from "./tabs";

/** Asks the editor of `pageId` to take the focus; `serial` makes every request a new one. */
export interface FocusRequest {
  pageId: string;
  serial: number;
  /** Where the focus was when asked; if the user has put it elsewhere since, the request lapses. */
  from: Element | null;
  /** Search words: put the cursor on the first place where one of them occurs (SR-01). */
  find?: string[];
  /**
   * Only arriving at the page (back/forward, quick switcher), not a wish to type in it: a very large
   * page then stays in its read view instead of building the editor (D-88).
   */
  arriving?: boolean;
  /** A block to put the cursor at (a backlink, NAV-16). */
  blockId?: string;
}

/** What else a focus request asks for (see {@link FocusRequest}). */
export type FocusOptions = Pick<FocusRequest, "find" | "arriving" | "blockId">;

// Device-local view state, like the expanded tree rows (no user data).
const LAST_PAGE_KEY = "ui.lastPage";
const TABS_KEY = "ui.tabs";
/** Pages visited on this device, newest first (NAV-07, M14-3). */
const RECENT_KEY = "ui.recent";
const RECENT_LIMIT = 50;

function storedRecent(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(value)
      ? value.filter((id): id is string => typeof id === "string").slice(0, RECENT_LIMIT)
      : [];
  } catch {
    return [];
  }
}

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Not critical: the app then starts with the start page.
  }
}

let tabCounter = 0;
const newTabId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `tab-${Date.now()}-${++tabCounter}`;

export function useNavigation(
  visibleIds: ReadonlySet<string>,
  ready: boolean,
  /** Whether a page that is not in the tree can still be opened: a record (DB-32). */
  canOpenOutsideTree: (pageId: string) => Promise<boolean>,
) {
  const [tabs, setTabs] = useState<Tabs>(() => initialTabs(newTabId));
  const [recent, setRecent] = useState<string[]>(storedRecent);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const restored = useRef(false);
  const current = activeTab(tabs);
  const selectedId = current.pageId;

  const noteRecent = useCallback((pageId: string | null) => {
    if (!pageId) return;
    setRecent((list) => {
      const next = [pageId, ...list.filter((id) => id !== pageId)].slice(0, RECENT_LIMIT);
      store(RECENT_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  // Remembered for the next start (M21-1); the open page also as before, for older versions.
  useEffect(() => {
    if (!restored.current) return;
    store(TABS_KEY, JSON.stringify(toStored(tabs)));
    store(LAST_PAGE_KEY, activeTab(tabs).pageId);
  }, [tabs]);

  const requestEditorFocus = useCallback((pageId: string, options: FocusOptions = {}) => {
    const from = typeof document === "undefined" ? null : document.activeElement;
    setFocusRequest((previous) => ({
      ...options,
      pageId,
      serial: (previous?.serial ?? 0) + 1,
      from,
    }));
  }, []);

  const open = useCallback(
    (pageId: string | null) => {
      setTabs((now) => openInActive(now, pageId));
      noteRecent(pageId);
    },
    [noteRecent],
  );

  const openInNewTab = useCallback(
    (pageId: string | null) => {
      setTabs((now) => openInNew(now, pageId, newTabId));
      noteRecent(pageId);
    },
    [noteRecent],
  );

  /** Closes the page wherever it is open (e.g. after moving it to the trash); histories stay. */
  const close = useCallback((pageId: string) => {
    setTabs((now) => clearPage(now, pageId));
  }, []);

  useEffect(() => {
    if (!ready || restored.current) return;
    restored.current = true;
    let remembered: unknown = null;
    try {
      remembered = JSON.parse(stored(TABS_KEY) ?? "null");
    } catch {
      remembered = null;
    }
    // Before tabs there was only the last page.
    const last = stored(LAST_PAGE_KEY);
    const fallback = last ? { tabs: [{ id: newTabId(), pageId: last }], active: "" } : null;
    const wanted = (remembered ?? fallback) as {
      tabs?: { id?: unknown; pageId?: unknown }[];
    } | null;
    const restoredTabs = fromStored(remembered ?? fallback, (id) => visibleIds.has(id));
    if (!restoredTabs) return;
    setTabs(restoredTabs);
    noteRecent(activeTab(restoredTabs).pageId);
    // Records are not in the tree: ask whether they can still be opened.
    for (const tab of wanted?.tabs ?? []) {
      const { id, pageId } = tab;
      if (typeof id !== "string" || typeof pageId !== "string" || visibleIds.has(pageId)) continue;
      canOpenOutsideTree(pageId).then(
        (can) => {
          if (!can) return;
          setTabs((now) => ({
            ...now,
            list: now.list.map((one) =>
              one.id === id && one.pageId === null
                ? { ...one, pageId, history: { entries: [pageId], index: 0 } }
                : one,
            ),
          }));
        },
        () => undefined,
      );
    }
  }, [ready, visibleIds, canOpenOutsideTree, noteRecent]);

  const isVisible = (pageId: string) => visibleIds.has(pageId);
  const go = (direction: -1 | 1) => {
    const next = stepActive(tabs, direction, isVisible);
    if (!next) return;
    setTabs(next.tabs);
    noteRecent(next.pageId);
    requestEditorFocus(next.pageId, { arriving: true });
  };
  const arriveAt = (next: Tabs) => {
    setTabs(next);
    const pageId = activeTab(next).pageId;
    noteRecent(pageId);
    if (pageId) requestEditorFocus(pageId, { arriving: true });
  };

  return {
    selectedId,
    open,
    close,
    back: () => go(-1),
    forward: () => go(1),
    canGoBack: step(current.history, -1, isVisible) !== null,
    canGoForward: step(current.history, 1, isVisible) !== null,
    /** Pages visited on this device, most recent first (kept across restarts, M14-3). */
    recentIds: recent,
    focusRequest,
    requestEditorFocus,
    tabs: tabs.list.map((tab) => ({ id: tab.id, pageId: tab.pageId })),
    activeTabId: tabs.active,
    openInNewTab,
    closeTab: (id: string) => arriveAt(closeTab(tabs, id, newTabId)),
    selectTab: (id: string) => arriveAt(selectTab(tabs, id)),
    cycleTab: (direction: 1 | -1) => arriveAt(cycleTab(tabs, direction)),
    moveTab: (id: string, index: number) => setTabs(moveTab(tabs, id, index)),
  };
}
