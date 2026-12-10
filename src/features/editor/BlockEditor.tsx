// The only place that uses BlockNote (docs/DEVELOPMENT.md, D-04). BlockNote edits the page's Yjs document
// directly; every change becomes a Yjs update that the write queue stores (ARCHITECTURE §4.1).

import { insertOrUpdateBlockForSlashMenu } from "@blocknote/core";
import {
  filterSuggestionItems,
  SuggestionMenu as SuggestionMenuExtension,
  SyntaxHighlightingExtension,
} from "@blocknote/core/extensions";
import { CollaborationExtension } from "@blocknote/core/yjs";
import { BlockNoteView } from "@blocknote/mantine";
// Only the editor's own styles: the app loads Mantine's once (main.tsx). The library's full style
// file brings a second copy that arrives with the editor, after the app's styles, and undoes every
// adjustment of a Mantine component made with a single class.
import "@blocknote/mantine/blocknoteStyles.css";
import {
  FilePanelController,
  FormattingToolbarController,
  getDefaultReactSlashMenuItems,
  LinkToolbarController,
  SideMenu,
  SideMenuController,
  SuggestionMenuController,
  useCreateBlockNote,
} from "@blocknote/react";
import { Button, Text, useComputedColorScheme } from "@mantine/core";
import { CalendarDays, FileUp, Link2, Radical, Sigma, SquarePlus } from "lucide-react";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ySyncPluginKey, yUndoPluginKey } from "y-prosemirror";
import type * as Y from "yjs";
import { findRecords } from "../../core/ipc";
import { markStartup } from "../../core/startup";
import { useI18n } from "../../i18n/I18nProvider";
import { formatDayLong } from "../../ui/dateFormat";
import { showNotice } from "../../ui/notice";
import { palette } from "../../ui/tokens";
import { DocumentImportDialog } from "../import/DocumentImportDialog";
import type { DocumentResult } from "../import/documents/readDocument";
import { copyLinkTo } from "../links/copyLink";
import { MarkerManager } from "../markers/MarkerManager";
import { assignedMap, blockMarkers, setDone } from "../markers/markers";
import { fold } from "../search/fold";
import { findPosition } from "../workspace/tree";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { resolveFileUrl, uploadFile } from "./attachments";
import classes from "./BlockEditor.module.css";
import { BlockHandleMenu } from "./BlockHandleMenu";
import { CALLOUT_SYMBOLS } from "./CalloutBlock";
import { CodeSpellcheckExtension } from "./codeSpellcheck";
import { markFresh, TemplateContentContext } from "./contentButton";
import { dateContent, markFreshDate } from "./DateChip";
import { dayFromWords, startsLikeDay } from "./dayWords";
import { placeImport, useIsEmpty } from "./documentImport";
import { EditorActionsContext } from "./editorActions";
import { EditorKeysExtension } from "./editorKeys";
import { FindBar } from "./FindBar";
import { selectFirstOccurrence } from "./findInPage";
import { FindInPageExtension } from "./findPlugin";
import { focusMovedOn, isNewFocusRequest, markFocusHandled } from "./focusRequests";
import { insertTemplateCopy } from "./insertTemplate";
import { LARGE_PAGE_BLOCKS, useBlockCount } from "./largePage";
import { isOpenableUrl, wantsToOpen } from "./links";
import { MarkerMenu, type MarkerRequest } from "./MarkerMenu";
import { markFreshInlineFormula } from "./MathBlock";
import { MarkerExtension, type MarkerSource, REDRAW_MARKERS } from "./markerPlugin";
import { syncSelectionFromDom } from "./markerTarget";
import { NestOnDropExtension } from "./nestOnDrop";
import { OpenLinkDialog } from "./OpenLinkDialog";
import { OwnFormattingToolbar } from "./OwnFormattingToolbar";
import { PageLockExtension, setPageLock } from "./pageLock";
import { PAGE_REF_TRIGGER, pageRefItems } from "./pageRefMenu";
import { handlePaste } from "./paste";
import { SafeLinkToolbar } from "./SafeLinkToolbar";
import { CONTENT_FRAGMENT, schema } from "./schema";
import { editorDictionary, groupedItems } from "./slashMenu";
import { SplitChangedError, splitPageAt, useSplitUndo } from "./splitPage";
import { editorThemes } from "./theme";
import { UploadPanel } from "./UploadPanel";
import { UndoStepsExtension } from "./undoSteps";
import { useHistoryKeys } from "./useHistoryKeys";
import { type StartAt, useViewState } from "./useViewState";
import { goToBlock } from "./viewState";

/** Records offered in the link menu, next to the pages. */
const RECORDS_IN_LINK_MENU = 10;

/** Colors for code (ED-12): loaded the first time a page shows a code block, not at start. */
const loadCodeHighlighter = () =>
  import("./codeHighlighter").then((module) => module.createCodeHighlighter());

// The library mounts the side menu as a component. Written inline in the render, it would be a new
// component each time the editor renders, and an open block menu would be built again under the
// pointer.
function OwnSideMenu() {
  return <SideMenu dragHandleMenu={BlockHandleMenu} />;
}

export function BlockEditor({
  doc,
  pageId,
  active,
  embedded,
  locked = false,
  startAt,
  openFind,
}: {
  doc: Y.Doc;
  pageId: string;
  /** False while the page is hidden but kept for its undo history (BH-UR-06). */
  active: boolean;
  /**
   * A part of a page, not the page (a text container, D-81): these blocks, and without what belongs to
   * a whole page: its find bar, remembered position and the block handle.
   */
  embedded?: { fragment: Y.XmlFragment };
  /** A protected page (ED-40): the blocks can be read, searched and copied, not changed. */
  locked?: boolean;
  /** Where a click in the read view asked to start typing (D-88), instead of the remembered place. */
  startAt?: StartAt;
  /** Opens the find bar at once: Cmd/Ctrl+F was pressed in the read view. */
  openFind?: boolean;
}) {
  const { t, language } = useI18n();
  const workspace = useWorkspace();
  const scheme = useComputedColorScheme("light");
  const [linkToOpen, setLinkToOpen] = useState<string | null>(null);
  const openLink = (url: string) => {
    if (isOpenableUrl(url)) setLinkToOpen(url);
  };
  // What the marker decorations read on every redraw (M14-6, D-99); refs keep it current.
  const defsRef = useRef(workspace.markerDefs);
  defsRef.current = workspace.markerDefs;
  const editorRef = useRef<typeof schema.BlockNoteEditor | null>(null);
  // Read by handlers that outlive a render (the marker decorations, the keys).
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const markerSource: MarkerSource = {
    doc,
    defs: () => defsRef.current,
    label: (def, done) =>
      def.checkable ? t(done ? "markers.done" : "markers.open", { name: def.name }) : def.name,
    onToggleDone: (blockId, markerId) => {
      if (lockedRef.current) return;
      const current = blockMarkers(doc)
        .get(blockId)
        ?.find((one) => one.markerId === markerId);
      if (!current) return;
      const state = editorRef.current?.prosemirrorState;
      const undo = state ? yUndoPluginKey.getState(state)?.undoManager : undefined;
      undo?.stopCapturing();
      setDone(doc, blockId, markerId, current.doneAt === null, Date.now(), ySyncPluginKey);
      undo?.stopCapturing();
    },
  };
  const editor = useCreateBlockNote(
    {
      schema,
      dictionary: editorDictionary(language),
      uploadFile,
      resolveFileUrl,
      pasteHandler: handlePaste,
      links: {
        // A plain click places the cursor; Cmd/Ctrl+click asks before opening (never in the webview).
        onClick: (event) => {
          if (!wantsToOpen(event)) return false;
          const anchor = (event.target as Element | null)?.closest("a");
          const href = anchor?.getAttribute("href");
          if (href && isOpenableUrl(href)) setLinkToOpen(href);
          return true;
        },
      },
      extensions: [
        CollaborationExtension({
          fragment: embedded?.fragment ?? doc.getXmlFragment(CONTENT_FRAGMENT),
          user: { name: t("editor.localUser"), color: palette.light.accent },
        }),
        // Before the undo steps: a change held back must not end the step being typed.
        PageLockExtension(),
        UndoStepsExtension(),
        EditorKeysExtension(),
        NestOnDropExtension(),
        FindInPageExtension(),
        CodeSpellcheckExtension(),
        SyntaxHighlightingExtension({ createHighlighter: loadCodeHighlighter }),
        // Paragraph markers belong to whole pages, not to text containers on a canvas (M14-6).
        ...(embedded ? [] : [MarkerExtension(markerSource)]),
      ],
    },
    [doc, language, embedded?.fragment],
  );
  // OFF-14: the first page shown after the start can be edited from here on.
  useEffect(() => {
    if (active) markStartup("page-ready");
  }, [active]);
  editorRef.current = editor;
  // Before the first paint, so a protected page never shows as editable (ED-40).
  useLayoutEffect(() => setPageLock(editor, locked), [editor, locked]);
  const sectionRef = useRef<HTMLElement>(null);
  // Undo would change a protected page past the editor's read-only mode: it acts on the document.
  useHistoryKeys(editor, sectionRef, active && !locked);
  const [markerRequest, setMarkerRequest] = useState<MarkerRequest | null>(null);
  const [managingMarkers, setManagingMarkers] = useState(false);
  // Marker changes are steps of the page's undo (D-99).
  useEffect(() => {
    if (embedded) return;
    try {
      yUndoPluginKey.getState(editor.prosemirrorState)?.undoManager.addToScope(assignedMap(doc));
    } catch {
      // Without the editor's undo the markers still work, just not with Cmd+Z.
    }
  }, [editor, doc, embedded]);
  // Renamed or new markers: draw the symbols anew.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the definitions are the moment to redraw.
  useEffect(() => {
    if (!embedded) editor.transact((tr) => tr.setMeta(REDRAW_MARKERS, true));
  }, [editor, embedded, workspace.markerDefs]);
  /** Cmd/Ctrl+J: the marker menu for the selected blocks, at the cursor. */
  const openMarkersAtCursor = () => {
    const view = editor.prosemirrorView;
    if (view) syncSelectionFromDom(view);
    const selected = editor.getSelection()?.blocks.map((one) => one.id);
    const blockIds = selected?.length ? selected : [editor.getTextCursorPosition().block.id];
    const at = view?.coordsAtPos(editor.prosemirrorState.selection.from);
    setMarkerRequest({ blockIds, x: at?.left ?? 0, y: at?.bottom ?? 0 });
  };
  useViewState(editor, pageId, sectionRef, active && !embedded, startAt);
  useSplitUndo(editor, workspace.moveToTrash, workspace.restore);
  const blockCount = useBlockCount(editor);
  const [splitError, setSplitError] = useState<string | null>(null);
  const templateContent = useContext(TemplateContentContext);
  const actions = {
    insertTemplate:
      templateContent && !locked
        ? async (blockId: string, templateId: string) => {
            const content = await templateContent(templateId);
            if (!content) return "missing" as const;
            try {
              return insertTemplateCopy(editor, blockId, content, embedded ? null : doc);
            } finally {
              content.destroy();
            }
          }
        : null,
    openLink,
    copyBlockLink: embedded
      ? null
      : (block: Parameters<typeof splitPageAt>[1]) => copyLinkTo(pageId, block.id, t),
    openMarkers: (block: Parameters<typeof splitPageAt>[1]) => {
      const box = sectionRef.current
        ?.querySelector(`[data-id="${CSS.escape(block.id)}"]`)
        ?.getBoundingClientRect();
      setMarkerRequest({ blockIds: [block.id], x: box?.left ?? 0, y: box?.bottom ?? 0 });
    },
    splitPageAt: (block: Parameters<typeof splitPageAt>[1]) => {
      if (locked) return;
      setSplitError(null);
      const title = workspace.pages.get(pageId)?.title || t("editor.titlePlaceholder");
      // A page outside the tree (an archived one, NAV-27) has no place there to follow: the new
      // page goes to the end below its parent if the tree shows that, else to the end at the top.
      const parentId = workspace.pages.get(pageId)?.parentId ?? null;
      const position = findPosition(workspace.roots, pageId) ?? {
        parentId: parentId !== null && workspace.treeIds.has(parentId) ? parentId : null,
        index: Number.MAX_SAFE_INTEGER - 1,
      };
      const createPage = () =>
        workspace.createPage(position.parentId, {
          title: t("editor.splitPageTitle", { title }),
          open: false,
          index: position.index + 1,
        });
      splitPageAt(editor, block, createPage, doc).catch((error: unknown) =>
        setSplitError(
          error instanceof SplitChangedError
            ? t("editor.splitPageChanged")
            : String((error as { message?: unknown } | null)?.message ?? error),
        ),
      );
    },
  };

  // A container opens for typing, with the cursor after what is there.
  const isEmbedded = embedded !== undefined;
  useEffect(() => {
    if (!isEmbedded) return;
    const last = editor.document.at(-1);
    if (last) editor.setTextCursorPosition(last, "end");
    editor.focus();
  }, [isEmbedded, editor]);

  // Takes the focus when asked to (Enter in a new page's title, back/forward; BH-FOC-01) – unless
  // the user has meanwhile put the focus somewhere else, e.g. clicked into the page tree while
  // the editor was still loading.
  const focusRequest = workspace.focusRequest;
  useEffect(() => {
    if (!active || !isNewFocusRequest(focusRequest, pageId)) return;
    markFocusHandled(focusRequest);
    if (focusMovedOn(focusRequest)) return;
    editor.focus();
    const { find, blockId } = focusRequest;
    if (find?.length || blockId) {
      // After the page restored its own cursor and scroll position (next frame), go to the hit or
      // the block (a backlink, NAV-16).
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (blockId) {
            // A link to a paragraph that is gone: the page opens, a notice says where to look
            // (BH-FOC-09).
            if (editor.getBlock(blockId)) goToBlock(editor, blockId, sectionRef.current);
            else showNotice(t("links.blockMissing"));
          } else if (find?.length) selectFirstOccurrence(editor, find.map(fold));
        }),
      );
    }
    // A language switch runs this again; the request counts as handled by then.
  }, [active, focusRequest, pageId, editor, t]);

  const insertPageRef = (targetId: string) =>
    editor.insertInlineContent([{ type: "pageRef", props: { pageId: targetId } }, " "]);
  const pageRefContext = {
    pages: Array.from(workspace.pages.values()),
    treeIds: workspace.treeIds,
    untitled: t("editor.titlePlaceholder"),
    group: t("pageRef.group"),
    createLabel: (title: string) =>
      title ? t("pageRef.create", { title }) : t("pageRef.createUntitled"),
    insert: insertPageRef,
    // New pages from a link become subpages of the current page and do not open (NAV-11).
    create: (title: string) =>
      void workspace.createPage(pageId, { title, open: false }).then(insertPageRef),
  };
  const pageRefSlashItem = {
    title: t("pageRef.menuTitle"),
    subtext: t("pageRef.menuSubtext"),
    aliases: ["link", "verweis", "seite", "page", PAGE_REF_TRIGGER],
    group: t("pageRef.group"),
    icon: <Link2 size={18} />,
    onItemClick: () =>
      editor.getExtension(SuggestionMenuExtension)?.openSuggestionMenu(PAGE_REF_TRIGGER, {
        deleteTriggerCharacter: true,
        ignoreQueryLength: true,
      }),
  };

  // A notice box (ED-09) next to the quote; its kind is picked with its symbol.
  const calloutSlashItem = {
    title: t("callout.menuTitle"),
    subtext: t("callout.menuSubtext"),
    aliases: ["hinweis", "box", "info", "tipp", "warnung", "achtung", "notice", "tip", "warning"],
    group: editor.dictionary.slash_menu.quote.group,
    icon: <CALLOUT_SYMBOLS.note size={18} />,
    onItemClick: () => insertOrUpdateBlockForSlashMenu(editor, { type: "callout" }),
  };

  // Formulas (ED-16): a block of its own, or within the text at the cursor; both open their source.
  const formulaAliases = [
    "formel",
    "formula",
    "math",
    "mathe",
    "latex",
    "katex",
    "gleichung",
    "equation",
  ];
  const formulaSlashItem = {
    title: t("formula.menuTitle"),
    subtext: t("formula.menuSubtext"),
    aliases: formulaAliases,
    group: editor.dictionary.slash_menu.code_block.group,
    icon: <Sigma size={18} />,
    onItemClick: () => markFresh(insertOrUpdateBlockForSlashMenu(editor, { type: "math" }).id),
  };
  const inlineFormulaSlashItem = {
    title: t("formula.inlineMenuTitle"),
    subtext: t("formula.inlineMenuSubtext"),
    aliases: [...formulaAliases, "inline"],
    group: editor.dictionary.slash_menu.code_block.group,
    icon: <Radical size={18} />,
    onItemClick: () => {
      markFreshInlineFormula();
      editor.insertInlineContent([{ type: "inlineMath", props: { source: "" } }]);
    },
  };

  // A date within text (ED-25): today with its field open, or the day typed after "/" in words
  // ("/morgen", "/nächsten Freitag", "/24.12."), which then comes first. While a day may still come
  // of the words and nothing else matches them, today's item stays, so the menu does not close in
  // the middle of a phrase; "/über" still shows only headings, not a date for "übermorgen".
  const dateGroup = editor.dictionary.slash_menu.emoji.group;
  const dateAliases = ["datum", "date", "tag", "day", "kalender", "calendar"];
  const dateSlashItems = (query: string, nothingElse: boolean) => {
    const day = dayFromWords(query);
    const keepsOpen = day === null && nothingElse && startsLikeDay(query);
    const today = {
      title: t("date.menuTitle"),
      subtext: t("date.menuSubtext"),
      aliases: keepsOpen ? [...dateAliases, query] : dateAliases,
      group: dateGroup,
      icon: <CalendarDays size={18} />,
      onItemClick: () => {
        markFreshDate();
        editor.insertInlineContent(dateContent(new Date()));
      },
    };
    const chosen = day && {
      title: t("date.menuDay", { date: formatDayLong(day, language) }),
      subtext: t("date.menuDaySubtext"),
      aliases: [query],
      group: dateGroup,
      icon: <CalendarDays size={18} />,
      onItemClick: () => editor.insertInlineContent(dateContent(day)),
    };
    return { first: chosen ? [chosen] : [], last: [today] };
  };

  // A content button (TPL-06): only where the app hands the editor its templates.
  const contentButtonSlashItem = {
    title: t("contentButton.menuTitle"),
    subtext: t("contentButton.menuSubtext"),
    aliases: ["schaltfläche", "button", "knopf", "inhalt", "content", "vorlage"],
    group: editor.dictionary.slash_menu.table.group,
    icon: <SquarePlus size={18} />,
    onItemClick: () =>
      markFresh(insertOrUpdateBlockForSlashMenu(editor, { type: "contentButton" }).id),
  };
  // A document or note export taken over into this page (docs/IMPORT.md), at the cursor.
  const [importAt, setImportAt] = useState<string | null>(null);
  const isEmpty = useIsEmpty(editor);
  const importSlashItem = {
    title: t("documentImport.menuTitle"),
    subtext: t("documentImport.menuSubtext"),
    aliases: ["pdf", "import", "importieren", "dokument", "document", "docx", "html", "enex"],
    group: editor.dictionary.slash_menu.file.group,
    icon: <FileUp size={18} />,
    onItemClick: () => setImportAt(editor.getTextCursorPosition().block.id),
  };
  const placeRead = (result: DocumentResult) =>
    placeImport(
      editor,
      result.parts,
      importAt ?? undefined,
      (title, fill, tags) => workspace.createPage(pageId, { title, open: false, fill, tags }),
      (tags) => t("documentImport.tags", { tags }),
    );
  const ownSlashItems = [
    calloutSlashItem,
    formulaSlashItem,
    inlineFormulaSlashItem,
    pageRefSlashItem,
    ...(templateContent ? [contentButtonSlashItem] : []),
    ...(embedded ? [] : [importSlashItem]),
  ];

  return (
    <section
      ref={sectionRef}
      className={`${classes.blocks} ${embedded ? classes.embedded : classes.editor}`}
      aria-label={t("editor.contentLabel")}
      onKeyDownCapture={(event) => {
        const mod = event.metaKey || event.ctrlKey;
        if (embedded || !mod || event.shiftKey || event.altKey || event.key.toLowerCase() !== "j")
          return;
        // Markers change the page: not while it is protected.
        if (lockedRef.current) return;
        // Only from the text: in the find bar of the page the key is not about paragraphs.
        if (!(event.target instanceof Element) || !event.target.closest(".bn-editor")) return;
        event.preventDefault();
        event.stopPropagation();
        openMarkersAtCursor();
      }}
    >
      {!embedded && <FindBar editor={editor} active={active} openAtStart={openFind} />}
      {blockCount > LARGE_PAGE_BLOCKS && (
        <Text size="sm" className={classes.hint}>
          {t("editor.largePage", { count: blockCount })}
        </Text>
      )}
      {splitError && (
        <Text size="sm" role="alert" className={classes.error}>
          {t("editor.splitPageFailed", { message: splitError })}
        </Text>
      )}
      <EditorActionsContext.Provider value={actions}>
        <BlockNoteView
          editor={editor}
          theme={editorThemes[scheme]}
          sideMenu={false}
          slashMenu={false}
          filePanel={false}
          linkToolbar={false}
          formattingToolbar={false}
        >
          <FilePanelController filePanel={UploadPanel} />
          <SuggestionMenuController
            triggerCharacter="/"
            getItems={async (query) => {
              const others = [...getDefaultReactSlashMenuItems(editor), ...ownSlashItems];
              const nothingElse = filterSuggestionItems(others, query).length === 0;
              const dates = dateSlashItems(query, nothingElse);
              return filterSuggestionItems(
                groupedItems([...dates.first, ...others, ...dates.last]),
                query,
              );
            }}
          />
          <SuggestionMenuController
            triggerCharacter={PAGE_REF_TRIGGER}
            getItems={async (query) =>
              pageRefItems(
                query,
                pageRefContext,
                // Records of collections in the archive stay out, like the pages there (NAV-27).
                await findRecords(query.trim(), RECORDS_IN_LINK_MENU).then(
                  (rows) => rows.filter((row) => workspace.treeIds.has(row.collectionId)),
                  () => [],
                ),
              )
            }
          />
          {!embedded && <SideMenuController sideMenu={OwnSideMenu} />}
          <LinkToolbarController linkToolbar={SafeLinkToolbar} />
          <FormattingToolbarController formattingToolbar={OwnFormattingToolbar} />
        </BlockNoteView>
      </EditorActionsContext.Provider>
      {!embedded && isEmpty && !locked && (
        <div className={classes.emptyActions}>
          <Button
            variant="subtle"
            size="xs"
            leftSection={<FileUp size={14} />}
            onClick={() => setImportAt(editor.document[0]?.id ?? null)}
          >
            {t("documentImport.emptyPage")}
          </Button>
        </div>
      )}
      {!embedded && (
        <DocumentImportDialog
          opened={importAt !== null}
          onClose={() => setImportAt(null)}
          onRead={placeRead}
        />
      )}
      <OpenLinkDialog url={linkToOpen} onClose={() => setLinkToOpen(null)} />
      {!embedded && (
        <MarkerMenu
          editor={editor}
          doc={doc}
          request={markerRequest}
          onClose={() => setMarkerRequest(null)}
          onManage={() => {
            setMarkerRequest(null);
            setManagingMarkers(true);
          }}
        />
      )}
      {!embedded && (
        <MarkerManager opened={managingMarkers} onClose={() => setManagingMarkers(false)} />
      )}
    </section>
  );
}
