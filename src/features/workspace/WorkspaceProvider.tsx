// Loads the workspace document and offers the page tree plus all tree actions to the UI.
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as Y from "yjs";
import { copyRecordsInto, createDoc, recordInfo, workspaceInfo } from "../../core/ipc";
import { markStartup } from "../../core/startup";
import { documents } from "../../core/ydoc";
import { currentWorkspaceId } from "../links/deepLink";
import * as markers from "../markers/markers";
import type { Area } from "./areas";
import { type CopyStore, copyContents, insertCopies, planDuplicate } from "./duplicate";
import { favoritePages, moveFavorite, setFavorite } from "./favorites";
import * as saved from "./savedSearches";
import {
  markDone,
  readSchedules,
  removeSchedules,
  type Schedule,
  type ScheduleSettings,
  setSchedule,
} from "./schedules";
import * as tags from "./tags";
import type { PageKind } from "./tree";
import * as tree from "./tree";
import { type FocusOptions, type FocusRequest, useNavigation } from "./useNavigation";
import { APP_VIEWS } from "./views";

export type WorkspaceStatus =
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "error"; message: string };

export interface WorkspaceContextValue {
  status: WorkspaceStatus;
  /** Name of the workspace (meta of the page tree), null until known. */
  name: string | null;
  /** The symbol and color of the workspace's tile (D-129). */
  look: tree.WorkspaceLook;
  setLook: (change: Partial<tree.WorkspaceLook>) => void;
  /** The tree as the sidebar shows it: without the trash and the archive. */
  roots: tree.TreeNode[];
  trash: tree.PageRecord[];
  /** Every page, trashed ones included (page links look up titles here). */
  pages: Map<string, tree.PageRecord>;
  /**
   * Pages that open as pages of the tree: neither they nor a page above them are in the trash.
   * Archived ones count too (links still lead to them); `treeIds` are those the tree shows.
   */
  visibleIds: Set<string>;
  /** Pages the tree shows: visible and not in the archive. */
  treeIds: Set<string>;
  /** Pages the archive lists (NAV-27), the latest first; their subpages lie there with them. */
  archived: tree.PageRecord[];
  /** Every page in the archive → the listed archived page it lies there with (maybe itself). */
  archiveOwners: ReadonlyMap<string, string>;
  /** Records opened as pages; they are not in the tree. */
  recordIds: ReadonlySet<string>;
  /** Templates not in the trash, oldest first (D-108); they open like pages but are not in the tree. */
  templates: tree.PageRecord[];
  /** Leaves a record that went to the trash. */
  closeRecord: (id: string) => void;
  selectedId: string | null;
  /** Opens a page (or none) and records it in the back/forward history (NAV-08). */
  select: (id: string | null) => void;
  back: () => void;
  forward: () => void;
  canGoBack: boolean;
  canGoForward: boolean;
  /** Pages opened in this session, most recent first. */
  recentIds: string[];
  /** The tabs (M21-1): what each shows (null: the start page), and the active one. */
  tabs: { id: string; pageId: string | null }[];
  activeTabId: string;
  /** Opens a page (or the start page) in a new tab after the active one. */
  openInNewTab: (id: string | null) => void;
  closeTab: (id: string) => void;
  selectTab: (id: string) => void;
  cycleTab: (direction: 1 | -1) => void;
  moveTab: (id: string, index: number) => void;
  /** Latest request to put the cursor into a page's text (BH-FOC-01, after back/forward). */
  focusRequest: FocusRequest | null;
  /** `find`: search words; the cursor goes to the first place where one occurs. */
  requestEditorFocus: (pageId: string, options?: FocusOptions) => void;
  /** Creates a page (and its content document) and returns its id; opens it unless told not to. */
  createPage: (parentId: string | null, options?: NewPageOptions) => Promise<string>;
  /**
   * Creates a template (D-108) whose content `fill` writes; it appears once the content is stored.
   * Returns its id; opens it only when told to.
   */
  createTemplate: (options: {
    title: string;
    icon: string | null;
    cover?: tree.PageCover | null;
    kind: "flow" | "canvas";
    fill: (content: Y.Doc) => void;
    open?: boolean;
  }) => Promise<string>;
  /**
   * Copies a page right below itself, alone or with its subpages (NAV-14, D-133), the copy titled
   * `title`; references between the copied pages point to the copies. The copy appears once all of
   * it is stored, as one step to undo, and opens. Resolves with its id.
   */
  duplicatePage: (id: string, options: { withSubpages: boolean; title: string }) => Promise<string>;
  rename: (id: string, title: string) => void;
  /** Gives a page a cover, moves the part shown, or (`null`) takes it away (ED-35). */
  setCover: (id: string, cover: tree.PageCover | null) => void;
  /** Makes a page at the top an area, changes it, or (`null`) makes it a plain page (M20-1). */
  setArea: (id: string, area: Area | null) => void;
  /** Page tags (NAV-22, D-144), sorted by name; deleted ones are left out. */
  tagDefs: tags.TagDef[];
  /** Deleted tags, to bring them back. */
  deletedTagDefs: tags.TagDef[];
  /** Every page with tags → the ids of its tags, sorted by name. */
  pageTags: Map<string, string[]>;
  /** Changes tags or their assignments and returns what the change returns; each change is a step of
   * its own to undo. */
  changeTags: <T>(change: (doc: Y.Doc) => T) => T;
  /** Saved searches (SR-12, D-148), sorted by name; deleted ones are left out. */
  savedSearches: saved.SavedSearch[];
  /** Saves, renames or deletes saved searches and returns what the change returns; not part of the
   * tree's undo, like the tag definitions. */
  changeSavedSearches: <T>(change: (doc: Y.Doc) => T) => T;
  /** Paragraph markers of the workspace (M14-6, D-99), in their order. */
  markerDefs: markers.MarkerDef[];
  /** Deleted markers, to bring them back. */
  deletedMarkerDefs: markers.MarkerDef[];
  /** Changes the marker definitions (the base set, one's own, renaming, deleting). */
  changeMarkers: (change: (doc: Y.Doc) => void) => void;
  move: (id: string, parentId: string | null, index: number) => void;
  /** Moves a page with its subpages to the archive (NAV-27); a step of its own to undo. */
  archive: (id: string) => void;
  /** Brings an archived page back to its place in the tree. */
  unarchive: (id: string) => void;
  moveToTrash: (id: string) => void;
  restore: (id: string) => void;
  deleteForever: (id: string) => void;
  /** Number of subpages below a page (trashed ones included). */
  subpageCount: (id: string) => number;
  /** Pinned pages that can be shown, in their own order (NAV-06). */
  favorites: tree.PageRecord[];
  /** Where own events are kept (D-93), once the first one was made. */
  calendarSetup: tree.CalendarSetup | null;
  setCalendarSetup: (setup: tree.CalendarSetup) => void;
  /** Where daily notes go and which template they come from (TPL-05). */
  dailySetup: tree.DailySetup;
  setDailySetup: (change: Partial<tree.DailySetup>) => void;
  /** Schedules of templates (TPL-04, D-112). */
  schedules: Schedule[];
  /** Sets (or with null removes) the schedule of a template; a new one starts on `today`. */
  setSchedule: (templateId: string, settings: ScheduleSettings | null, today: string) => void;
  /** Notes that a schedule handled a day. */
  scheduleDone: (templateId: string, day: string) => void;
  /** Forgets the schedule of a record template deleted for good (pages: `deleteForever` does it). */
  removeSchedule: (templateId: string) => void;
  setFavorite: (id: string, favorite: boolean) => void;
  /** Protects a page against changes of its content and title, or lifts it (ED-40). */
  setReadOnly: (id: string, readOnly: boolean) => void;
  /** Moves a favorite before another one (null: to the end). */
  moveFavorite: (id: string, beforeId: string | null) => void;
  /** Undo/redo the last tree change made here (one step per operation, BH-UR). */
  undo: () => void;
  redo: () => void;
}

export interface NewPageOptions {
  title?: string;
  icon?: string | null;
  /** The cover of the template it comes from (ED-35). */
  cover?: tree.PageCover | null;
  open?: boolean;
  index?: number;
  kind?: PageKind;
  area?: Area;
  /** Makes it the daily note of this day, "YYYY-MM-DD" (TPL-05). */
  dailyNote?: string;
  /**
   * Made by a schedule (TPL-04): marked with template and day, and not a step of the tree's undo –
   * the user did not make it.
   */
  scheduled?: string;
  /** The page an import landed below (IO-10, D-119): offers to undo the import. */
  importRoot?: boolean;
  /** Tags by name (D-144), e.g. those of an imported note: given in the same step as the page. */
  tags?: string[];
  /**
   * Writes the first content (a template's, D-108). The page appears in the tree only once this
   * content is stored, so a failure never leaves a half-made page behind.
   */
  fill?: (content: Y.Doc) => void;
}

/** Origin of what a schedule writes (TPL-04): the tree's undo leaves it alone. */
const SCHEDULE_ORIGIN = "schedule";

/** Writes the first content of a new document and waits until it is stored. */
async function fillDocument(id: string, fill: (content: Y.Doc) => void): Promise<void> {
  const content = await documents.acquire(id);
  try {
    fill(content);
  } finally {
    // Resolves only once the content is stored (or kept in the emergency journal).
    await documents.release(id);
  }
}

/** The documents a duplicate copies from and into (NAV-14). */
const copyStore: CopyStore = {
  createDoc: (kind) => createDoc(kind === "flow" ? "page" : kind),
  fill: async (sourceId, id, write) => {
    const source = await documents.acquire(sourceId);
    try {
      await fillDocument(id, (content) => write(source, content));
    } finally {
      await documents.release(sourceId);
    }
  },
  copyRecords: async (sourceId, id) => {
    // Blocks typed a moment ago may still be on their way: the core goes by what it holds to tell
    // which records have blocks to copy.
    await documents.flushAll();
    return copyRecordsInto(sourceId, id);
  },
};

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

/** The ids of every page in a tree. */
function idsOf(roots: readonly tree.TreeNode[]): Set<string> {
  const ids = new Set<string>();
  const collect = (nodes: readonly tree.TreeNode[]) => {
    for (const node of nodes) {
      ids.add(node.page.id);
      collect(node.children);
    }
  };
  collect(roots);
  return ids;
}

export function WorkspaceProvider({
  children,
  defaultName,
}: {
  children: ReactNode;
  defaultName: string;
}) {
  const [doc, setDoc] = useState<Y.Doc | null>(null);
  const [status, setStatus] = useState<WorkspaceStatus>({ kind: "loading" });
  const [version, setVersion] = useState(0);
  const [undoManager, setUndoManager] = useState<Y.UndoManager | null>(null);
  // Only used when a new workspace is set up; a language switch must not reload the workspace.
  const initialName = useRef(defaultName);

  useEffect(() => {
    let active = true;
    let docId: string | null = null;
    workspaceInfo()
      .then(async (info) => {
        docId = info.workspaceDocId;
        const loaded = await documents.acquire(info.workspaceDocId);
        if (!active) return;
        tree.initWorkspace(loaded, initialName.current, Date.now());
        setDoc(loaded);
        setStatus({ kind: "ready" });
        markStartup("workspace-ready");
      })
      .catch((error: unknown) => {
        if (active)
          setStatus({
            kind: "error",
            message: String((error as { message?: unknown })?.message ?? error),
          });
      });
    return () => {
      active = false;
      if (docId) void documents.release(docId);
    };
  }, []);

  // Any change of the tree document (local or loaded) re-renders the tree.
  useEffect(() => {
    if (!doc) return;
    const refresh = () => setVersion((value) => value + 1);
    doc.on("update", refresh);
    return () => doc.off("update", refresh);
  }, [doc]);

  // Tracks only local tree edits (origin null); loaded or synced changes are never undone here.
  // Tagging a page counts as such an edit (D-144); the tag definitions do not.
  useEffect(() => {
    if (!doc) return;
    const manager = new Y.UndoManager([doc.getMap("pages"), tags.assignedMap(doc)]);
    setUndoManager(manager);
    return () => manager.destroy();
  }, [doc]);

  // The archived pages count as pages of the tree; the sidebar leaves them out (NAV-27).
  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the change signal of the Yjs document
  const aliveRoots = useMemo(
    () => (doc ? tree.buildTree(doc, { archived: true }) : []),
    [doc, version],
  );
  const roots = useMemo(() => tree.withoutArchived(aliveRoots), [aliveRoots]);
  const archived = useMemo(() => tree.archivedPages(aliveRoots), [aliveRoots]);
  const archiveOwners = useMemo(() => tree.archiveOwners(aliveRoots), [aliveRoots]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the change signal of the Yjs document
  const trash = useMemo(() => (doc ? tree.trashedPages(doc) : []), [doc, version]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the change signal of the Yjs document
  const pages = useMemo(() => (doc ? tree.allPages(doc) : new Map()), [doc, version]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the change signal of the Yjs document
  const templates = useMemo(() => (doc ? tree.templatePages(doc) : []), [doc, version]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the change signal of the Yjs document
  const name = useMemo(() => (doc ? tree.workspaceName(doc) : null), [doc, version]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the change signal of the Yjs document
  const look = useMemo(
    () => (doc ? tree.workspaceLook(doc) : { icon: null, iconColor: null }),
    [doc, version],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the change signal of the Yjs document
  const calendarSetup = useMemo(() => (doc ? tree.calendarSetup(doc) : null), [doc, version]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the change signal of the Yjs document
  const dailySetup = useMemo(
    () => (doc ? tree.dailySetup(doc) : { journalPage: null, dailyTemplate: null }),
    [doc, version],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the change signal of the Yjs document
  const schedules = useMemo(() => (doc ? readSchedules(doc) : []), [doc, version]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the change signal of the Yjs document
  const tagDefs = useMemo(() => (doc ? tags.tagDefs(doc) : []), [doc, version]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the change signal of the Yjs document
  const deletedTagDefs = useMemo(() => (doc ? tags.deletedTagDefs(doc) : []), [doc, version]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the change signal of the Yjs document
  const pageTags = useMemo(
    () => (doc ? tags.pageTagIds(doc, tagDefs) : new Map<string, string[]>()),
    [doc, version, tagDefs],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the change signal of the Yjs document
  const savedSearches = useMemo(() => (doc ? saved.savedSearches(doc) : []), [doc, version]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the change signal of the Yjs document
  const markerDefs = useMemo(() => (doc ? markers.markerDefs(doc) : []), [doc, version]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the change signal of the Yjs document
  const deletedMarkerDefs = useMemo(
    () => (doc ? markers.deletedMarkerDefs(doc) : []),
    [doc, version],
  );
  const visibleIds = useMemo(() => idsOf(aliveRoots), [aliveRoots]);
  const treeIds = useMemo(() => idsOf(roots), [roots]);
  const favorites = useMemo(() => favoritePages(pages.values(), treeIds), [pages, treeIds]);
  // Records can be opened as pages (DB-32), but are not in the tree: those opened so far.
  const [recordIds, setRecordIds] = useState<ReadonlySet<string>>(new Set());
  // Templates open like pages, to be edited (D-108).
  const templateIds = useMemo(() => new Set(templates.map((page) => page.id)), [templates]);
  const openableIds = useMemo(
    () => new Set([...visibleIds, ...recordIds, ...templateIds, ...APP_VIEWS]),
    [visibleIds, recordIds, templateIds],
  );
  const canOpenRecord = useCallback(async (id: string) => {
    const record = await recordInfo(id).catch(() => null);
    if (!record || record.trashedAt !== null) return false;
    setRecordIds((known) => new Set([...known, id]));
    return true;
  }, []);
  const navigation = useNavigation(openableIds, status.kind === "ready", canOpenRecord);

  const withDoc = useCallback(
    (action: (current: Y.Doc) => void) => {
      if (!doc) throw new Error("workspace is not loaded");
      action(doc);
    },
    [doc],
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      status,
      name,
      look,
      setLook: (change) => withDoc((current) => tree.setWorkspaceLook(current, change)),
      roots,
      trash,
      pages,
      visibleIds,
      treeIds,
      archived,
      archiveOwners,
      recordIds,
      templates,
      selectedId: navigation.selectedId,
      select: (id) => {
        if (id === null || visibleIds.has(id) || templateIds.has(id) || APP_VIEWS.has(id)) {
          navigation.open(id);
          return;
        }
        void canOpenRecord(id).then((can) => {
          if (can) navigation.open(id);
        });
      },
      closeRecord: (id) => {
        navigation.close(id);
        setRecordIds((known) => new Set([...known].filter((other) => other !== id)));
      },
      back: navigation.back,
      forward: navigation.forward,
      canGoBack: navigation.canGoBack,
      canGoForward: navigation.canGoForward,
      recentIds: navigation.recentIds,
      tabs: navigation.tabs,
      activeTabId: navigation.activeTabId,
      openInNewTab: (id) => {
        if (id === null || visibleIds.has(id) || templateIds.has(id) || APP_VIEWS.has(id)) {
          navigation.openInNewTab(id);
          return;
        }
        void canOpenRecord(id).then((can) => {
          if (can) navigation.openInNewTab(id);
        });
      },
      closeTab: navigation.closeTab,
      selectTab: navigation.selectTab,
      cycleTab: navigation.cycleTab,
      moveTab: navigation.moveTab,
      focusRequest: navigation.focusRequest,
      requestEditorFocus: navigation.requestEditorFocus,
      createPage: async (parentId, options = {}) => {
        // The content document exists in Rust before the tree points to it. A collection's
        // document holds its schema and views (D-69), a canvas's its elements (D-79).
        const kind = options.kind ?? "flow";
        const id = await createDoc(kind === "flow" ? "page" : kind);
        if (options.fill) await fillDocument(id, options.fill);
        withDoc((current) => {
          const add = () => {
            tree.createPage(current, {
              id,
              parentId,
              title: options.title,
              index: options.index,
              kind,
              area: options.area,
              dailyNote: options.dailyNote,
              scheduled: options.scheduled,
              importRoot: options.importRoot,
              now: Date.now(),
            });
            if (options.icon) tree.setIcon(current, id, options.icon, Date.now());
            if (options.cover) tree.setCover(current, id, options.cover, Date.now());
            for (const name of options.tags ?? [])
              tags.tagPageByName(current, id, name, Date.now());
          };
          // The tree's undo follows only changes without an origin.
          current.transact(add, options.scheduled ? SCHEDULE_ORIGIN : null);
        });
        if (options.open !== false) navigation.open(id);
        return id;
      },
      createTemplate: async ({ title, icon, cover, kind, fill, open = false }) => {
        const id = await createDoc(kind === "flow" ? "page" : kind);
        await fillDocument(id, fill);
        withDoc((current) =>
          tree.createTemplate(current, { id, title, icon, cover, kind, now: Date.now() }),
        );
        if (open) navigation.open(id);
        return id;
      },
      duplicatePage: async (id, { withSubpages, title }) => {
        const plan = planDuplicate(roots, id, withSubpages);
        if (!doc || !plan) throw new Error(`page ${id} cannot be duplicated`);
        const ids = await copyContents(plan, copyStore, currentWorkspaceId());
        // A step of its own to undo, even right after another change of the tree: the undo
        // manager would otherwise merge changes made within half a second of each other.
        undoManager?.stopCapturing();
        const copyId = insertCopies(doc, plan, ids, title, Date.now());
        undoManager?.stopCapturing();
        navigation.open(copyId);
        return copyId;
      },
      rename: (id, title) => withDoc((current) => tree.renamePage(current, id, title, Date.now())),
      setCover: (id, cover) => {
        // Another picture, or none, is a step of its own to undo; moves of the part shown that
        // follow each other closely are one.
        const newPicture = pages.get(id)?.cover?.url !== cover?.url;
        if (newPicture) undoManager?.stopCapturing();
        withDoc((current) => tree.setCover(current, id, cover, Date.now()));
        if (newPicture) undoManager?.stopCapturing();
      },
      setArea: (id, area) => withDoc((current) => tree.setArea(current, id, area, Date.now())),
      tagDefs,
      deletedTagDefs,
      pageTags,
      changeTags: <T,>(change: (current: Y.Doc) => T): T => {
        if (!doc) throw new Error("workspace is not loaded");
        undoManager?.stopCapturing();
        const result = change(doc);
        undoManager?.stopCapturing();
        return result;
      },
      savedSearches,
      changeSavedSearches: <T,>(change: (current: Y.Doc) => T): T => {
        if (!doc) throw new Error("workspace is not loaded");
        return change(doc);
      },
      markerDefs,
      deletedMarkerDefs,
      changeMarkers: (change) => withDoc(change),
      move: (id, parentId, index) =>
        withDoc((current) => tree.movePage(current, id, parentId, index, Date.now())),
      // Steps of their own to undo, apart from a rename typed just before.
      archive: (id) => {
        undoManager?.stopCapturing();
        withDoc((current) => tree.setArchived(current, id, Date.now()));
        undoManager?.stopCapturing();
      },
      unarchive: (id) => {
        undoManager?.stopCapturing();
        withDoc((current) => tree.setArchived(current, id, null));
        undoManager?.stopCapturing();
      },
      moveToTrash: (id) => {
        withDoc((current) => tree.trashPage(current, id, Date.now()));
        navigation.close(id);
      },
      restore: (id) => withDoc((current) => tree.restorePage(current, id, Date.now())),
      // A template's schedule goes with it (D-112), the tags of the pages too (D-144).
      deleteForever: (id) =>
        withDoc((current) =>
          current.transact(() => {
            const gone = tree.deletePermanently(current, id);
            removeSchedules(current, gone);
            tags.removePageTags(current, gone);
          }),
        ),
      subpageCount: (id) => (doc ? tree.subtreeIds(doc, id).length - 1 : 0),
      favorites,
      calendarSetup,
      setCalendarSetup: (setup) => withDoc((current) => tree.setCalendarSetup(current, setup)),
      dailySetup,
      setDailySetup: (change) => withDoc((current) => tree.setDailySetup(current, change)),
      schedules,
      setSchedule: (templateId, settings, today) =>
        withDoc((current) => setSchedule(current, templateId, settings, today)),
      scheduleDone: (templateId, day) =>
        withDoc((current) =>
          current.transact(() => markDone(current, templateId, day), SCHEDULE_ORIGIN),
        ),
      removeSchedule: (templateId) => withDoc((current) => removeSchedules(current, [templateId])),
      setFavorite: (id, favorite) =>
        withDoc((current) => setFavorite(current, pages.values(), id, favorite)),
      setReadOnly: (id, readOnly) => {
        // A step of its own to undo, apart from a rename typed just before.
        undoManager?.stopCapturing();
        withDoc((current) => tree.setReadOnly(current, id, readOnly));
        undoManager?.stopCapturing();
      },
      moveFavorite: (id, beforeId) =>
        withDoc((current) => moveFavorite(current, favorites, id, beforeId)),
      undo: () => undoManager?.undo(),
      redo: () => undoManager?.redo(),
    }),
    [
      status,
      name,
      look,
      roots,
      trash,
      pages,
      visibleIds,
      treeIds,
      archived,
      archiveOwners,
      recordIds,
      templates,
      templateIds,
      canOpenRecord,
      navigation,
      withDoc,
      undoManager,
      doc,
      favorites,
      calendarSetup,
      dailySetup,
      schedules,
      markerDefs,
      deletedMarkerDefs,
      tagDefs,
      deletedTagDefs,
      pageTags,
      savedSearches,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error("useWorkspace must be used inside <WorkspaceProvider>");
  return context;
}
