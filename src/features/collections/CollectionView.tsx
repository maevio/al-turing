// A collection page (DB-01; docs/DATABASES.md, D-69): its title, its table and its schema. Undo and
// redo work on the whole page: values and records through the core, schema and view through the
// history of the collection document, all in the order they happened (BH-UR-03).
import { Drawer, Group, Loader, Stack, Text } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Y from "yjs";
import { useI18n } from "../../i18n/I18nProvider";
import { ViewActions } from "../../ui/ViewActions";
import { CollectionCalendar } from "../calendar/CollectionCalendar";
import { historyAction } from "../editor/historyKeys";
import { useCover } from "../editor/PageCover";
import { PageTags } from "../tags/PageTags";
import { TagButton } from "../tags/TagPicker";
import { FavoriteButton } from "../workspace/FavoriteButton";
import { PageTitle } from "../workspace/PageTitle";
import type { PageRecord } from "../workspace/tree";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { historyOf } from "./actionHistory";
import { BoardView } from "./BoardView";
import { CsvActions } from "./CsvActions";
import classes from "./collections.module.css";
import { GalleryView } from "./GalleryView";
import { ListView } from "./ListView";
import { RecordPage } from "./RecordPage";
import { RecordsTable } from "./RecordsTable";
import { RecordTemplatesMenu } from "./RecordTemplatesMenu";
import { recordsChanged } from "./recordEvents";
import { SchemaPanel } from "./SchemaPanel";
import { initCollection, type Property, properties } from "./schema";
import { useDocument } from "./useDocument";
import { ViewSearchField } from "./ViewSearchField";
import { ViewTabs } from "./ViewTabs";
import { ViewToolbar } from "./ViewToolbar";
import { EMPTY_VIEW, listViews, TABLE_VIEW, type ViewInfo, viewState } from "./view";

const NO_COLUMNS: Property[] = [];
/** How long typing in the search of a view rests before the view asks again. */
const SEARCH_DELAY_MS = 200;
const NO_VIEWS: ViewInfo[] = [{ id: TABLE_VIEW, name: null, layout: "table", sortKey: "a0" }];

// Which view is showing is a matter of this computer, not of the collection.
const activeViewKey = (id: string) => `ui.collection.view.${id}`;

function savedView(id: string): string | null {
  try {
    return globalThis.localStorage?.getItem(activeViewKey(id)) ?? null;
  } catch {
    return null;
  }
}

function saveView(id: string, viewId: string): void {
  try {
    globalThis.localStorage?.setItem(activeViewKey(id), viewId);
  } catch {
    // Then it starts with the first view next time.
  }
}

/** Whether the field holds typing of its own that its own undo should take back first. */
function hasOwnUndo(target: HTMLElement): boolean {
  if (!(target instanceof HTMLInputElement) || target.type === "checkbox") return false;
  const dirty = target.dataset.dirty;
  return dirty === undefined ? target.value !== target.defaultValue : dirty === "true";
}

export function CollectionView({
  page,
  active,
  banner = null,
}: {
  page: PageRecord;
  active: boolean;
  /** A band below the page's actions: that the collection is archived (NAV-27). */
  banner?: ReactNode;
}) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  // The cover of a collection lives in the page tree, like that of any page (ED-35).
  const cover = useCover({
    cover: page.cover ?? null,
    save: (next) => workspace.setCover(page.id, next),
    onHistory: (action) => (action === "undo" ? workspace.undo() : workspace.redo()),
  });
  const content = useRef<HTMLDivElement>(null);
  const loaded = useDocument(page.id);
  const doc = loaded.kind === "ready" ? loaded.doc : null;
  const history = historyOf(page.id);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [chosenView, setChosenView] = useState<string | null>(() => savedView(page.id));
  const [peek, setPeek] = useState<{ id: string; created: boolean } | null>(null);
  const peekId = peek?.id ?? null;
  const openPeek = useCallback((id: string, created = false) => setPeek({ id, created }), []);
  // The search of the view (DB-35) stays while switching views and is never saved.
  const [searchText, setSearchText] = useState("");
  const [search] = useDebouncedValue(searchText.trim(), SEARCH_DELAY_MS);
  // Tells the view that something it shows changed: in the peek, or while this page was hidden.
  const [changes, setChanges] = useState(0);
  const noteChange = useCallback(() => setChanges((count) => count + 1), []);
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) noteChange();
    wasActive.current = active;
  }, [active, noteChange]);
  useEffect(() => {
    recordsChanged.addEventListener("changed", noteChange);
    return () => recordsChanged.removeEventListener("changed", noteChange);
  }, [noteChange]);

  useEffect(() => {
    if (doc) initCollection(doc);
  }, [doc]);

  // Changes to the schema and the view join the same history, step by step.
  useEffect(() => {
    if (!doc) return;
    const scope = [doc.getMap("properties"), doc.getMap("views")];
    const manager = new Y.UndoManager(scope, { captureTimeout: 0 });
    const added = (event: { type: "undo" | "redo" }) => {
      if (event.type !== "undo" || manager.undoing || manager.redoing) return;
      history.add({ undo: () => manager.undo(), redo: () => manager.redo() });
    };
    manager.on("stack-item-added", added);
    return () => {
      manager.off("stack-item-added", added);
      manager.destroy();
    };
  }, [doc, history]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `loaded` changes with every update.
  const columns = useMemo(() => (doc ? properties(doc) : NO_COLUMNS), [doc, loaded]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `loaded` changes with every update.
  const views = useMemo(() => (doc ? listViews(doc) : NO_VIEWS), [doc, loaded]);
  const shown = views.find((candidate) => candidate.id === chosenView) ?? views[0] ?? NO_VIEWS[0];
  const activeId = shown?.id ?? TABLE_VIEW;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `loaded` changes with every update.
  const view = useMemo(
    () => (doc ? viewState(doc, activeId) : EMPTY_VIEW),
    [doc, loaded, activeId],
  );

  // On the document: after Enter in a cell, or a click on a button in WebKit, nothing has the focus,
  // and the webview's own undo would act on the page's DOM. Hidden pages stay mounted (BH-UR-06);
  // only the visible one may react.
  useEffect(() => {
    // In the peek, keys belong to the record.
    if (!active || peekId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const action = historyAction(event);
      if (!action || event.defaultPrevented) return;
      const target = event.target as HTMLElement;
      const here = target === document.body || content.current?.contains(target);
      if (!here || hasOwnUndo(target)) return;
      event.preventDefault();
      setHistoryError(null);
      history[action]().catch((failure: unknown) =>
        setHistoryError(
          t("collection.error", {
            message: String((failure as { message?: unknown })?.message ?? failure),
          }),
        ),
      );
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active, peekId, history, t]);

  return (
    <>
      {cover.band}
      <Stack gap="lg" className={classes.page} aria-label={t("collection.label")} role="region">
        <div>
          <PageTitle page={page} />
          <PageTags pageId={page.id} />
        </div>
        <ViewActions active={active}>
          <FavoriteButton pageId={page.id} />
          <TagButton pageId={page.id} />
          {cover.add}
        </ViewActions>
        {banner}
        <div ref={content} className={classes.content}>
          <Group gap="sm" justify="space-between">
            <ViewTabs
              doc={doc}
              views={views}
              activeId={activeId}
              onSelect={(id) => {
                setChosenView(id);
                saveView(page.id, id);
              }}
            />
            {doc && (
              <Group gap={4}>
                <ViewSearchField value={searchText} onChange={setSearchText} active={active} />
                <ViewToolbar
                  doc={doc}
                  viewId={activeId}
                  layout={shown?.layout ?? "table"}
                  view={view}
                  columns={columns}
                />
                <RecordTemplatesMenu
                  doc={doc}
                  collectionId={page.id}
                  history={history}
                  changes={changes}
                  onOpen={openPeek}
                  onChanged={noteChange}
                />
                <CsvActions
                  doc={doc}
                  collectionId={page.id}
                  collectionTitle={page.title}
                  viewId={activeId}
                  view={view}
                  columns={columns}
                  history={history}
                  onChanged={noteChange}
                />
              </Group>
            )}
          </Group>
          {shown?.layout === "table" && (
            <RecordsTable
              key={activeId}
              collectionId={page.id}
              doc={doc}
              columns={columns}
              viewId={activeId}
              view={view}
              history={history}
              onOpen={openPeek}
              changes={changes}
              search={search}
            />
          )}
          {shown?.layout === "board" && doc && (
            <BoardView
              key={activeId}
              collectionId={page.id}
              doc={doc}
              columns={columns}
              viewId={activeId}
              view={view}
              history={history}
              onOpen={openPeek}
              changes={changes}
              search={search}
            />
          )}
          {shown?.layout === "list" && doc && (
            <ListView
              key={activeId}
              collectionId={page.id}
              doc={doc}
              columns={columns}
              viewId={activeId}
              view={view}
              history={history}
              onOpen={openPeek}
              changes={changes}
              search={search}
            />
          )}
          {shown?.layout === "gallery" && doc && (
            <GalleryView
              key={activeId}
              collectionId={page.id}
              doc={doc}
              columns={columns}
              viewId={activeId}
              view={view}
              history={history}
              onOpen={openPeek}
              changes={changes}
              search={search}
            />
          )}
          {shown?.layout === "calendar" && doc && (
            <CollectionCalendar
              key={activeId}
              collectionId={page.id}
              collectionTitle={page.title}
              doc={doc}
              columns={columns}
              viewId={activeId}
              view={view}
              history={history}
              active={active}
              onOpen={openPeek}
              changes={changes}
              search={search}
            />
          )}
          {historyError && (
            <Text role="alert" size="sm" c="var(--bw-danger)">
              {historyError}
            </Text>
          )}
          {loaded.kind === "loading" && <Loader size="sm" aria-label={t("editor.loading")} />}
          {loaded.kind === "error" && (
            <Text role="alert" c="var(--bw-danger)">
              {t("editor.loadError", { message: loaded.message })}
            </Text>
          )}
          {doc && <SchemaPanel doc={doc} collectionId={page.id} />}
        </div>
        <Drawer
          opened={peekId !== null}
          onClose={() => {
            setPeek(null);
            // What was written in the record may show in the view: its picture in a gallery.
            noteChange();
          }}
          position="right"
          size="min(760px, 90vw)"
          title={t("collection.peekTitle")}
        >
          {peek && (
            <RecordPage
              key={peek.id}
              recordId={peek.id}
              active={active}
              peek
              focusTitle={peek.created}
              onChanged={noteChange}
              onOpenRecord={openPeek}
              onLeave={() => setPeek(null)}
            />
          )}
        </Drawer>
      </Stack>
    </>
  );
}
