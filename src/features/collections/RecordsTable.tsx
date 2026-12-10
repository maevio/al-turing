// The table of a collection (DB-01, DB-02, DB-13, DB-18, DB-29, DB-30, BH-BIG-07): title, values
// and the system properties "created" and "changed", grouped by a property if the view says so,
// with calculations at its foot. Only the rows in sight exist, and only what they show is loaded.
// The core writes all changes (D-69, D-71); each one can be undone (actionHistory.ts).
import { Button, Group, Stack, Text } from "@mantine/core";
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import { Plus, RotateCcw } from "lucide-react";
import {
  type DragEvent,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type * as Y from "yjs";
import {
  type CellValue,
  queryView,
  type RecordRow,
  recordPosition,
  setRecordTitle,
  setRecordValue,
  trashRecords,
  type ViewQuery,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { momentFormatter, useDateFormats } from "../../ui/dateFormat";
import {
  tableActionWidthPx,
  tableColumnWidthPx,
  tableDateWidthPx,
  tableHeaderHeightPx,
  tableRowHeightPx,
  tableTitleWidthPx,
} from "../../ui/tokens";
import { useWeekStart } from "../../ui/weekStart";
import type { ActionHistory } from "./actionHistory";
import { type Card, positionsForDrop } from "./boardMove";
import { CalculationRow } from "./CalculationRow";
import { type Calculation, calculationsFor, isCalculation } from "./calculations";
import classes from "./collections.module.css";
import { groupProperty } from "./GroupPanel";
import { groupsOf, type RecordGroup } from "./groups";
import { positionsBefore, writePositions } from "./positions";
import { makeRecord } from "./recordTemplates";
import { type Property, RELATION } from "./schema";
import { GroupHead, GroupMore } from "./TableGroupRows";
import { HeaderCell, TableRow } from "./TableParts";
import { syncSchema } from "./typeChange";
import { useColumnSummaries } from "./useColumnSummaries";
import { useRecordChange } from "./useRecordChange";
import { useTableLines } from "./useTableLines";
import {
  FIELD_CHANGED,
  FIELD_CREATED,
  FIELD_TITLE,
  nextSort,
  setCalculation,
  setColumnWidth,
  setGroupFolded,
  setViewSorts,
  type ViewState,
  visibleFields,
} from "./view";
import { fieldInUse } from "./viewFilters";
import { emptyViewText, viewQueryFilters } from "./viewSearch";

const ROW_TYPE = "application/x-notiz-row";

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

const TRASH_PAGE = 200;

interface Props {
  collectionId: string;
  /** The collection document, once loaded: new options, the order and widths are written there. */
  doc: Y.Doc | null;
  columns: Property[];
  viewId: string;
  view: ViewState;
  history: ActionHistory;
  /** Opens a record beside the view (DB-32); a new one with the cursor in its title. */
  onOpen: (recordId: string, created?: boolean) => void;
  /** Changes when something this view shows changed elsewhere. */
  changes: number;
  /** The words typed into the search of the view (DB-35). */
  search: string;
}

export function RecordsTable({
  collectionId,
  doc,
  columns,
  viewId,
  view,
  history,
  onOpen,
  changes,
  search,
}: Props) {
  const { t, language } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [trashCount, setTrashCount] = useState(0);
  const [trashed, setTrashed] = useState<RecordRow[] | null>(null);
  // The line whose title gets the focus: the key of a record's line (useTableLines).
  const [focusKey, setFocusKey] = useState<string | null>(null);
  // A new record of a grouped table, until its line is there.
  const [pendingFocus, setPendingFocus] = useState<string | null>(null);
  const [dragWidth, setDragWidth] = useState<{ field: string; width: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const draggedRow = useRef<{ row: RecordRow; index: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const focusedIndex = useRef<number | null>(null);

  const showError = useCallback(
    (failure: unknown) => setError(t("collection.error", { message: messageOf(failure) })),
    [t],
  );
  // Filters and sorts on a deleted property wait until it comes back; relative days are worked out
  // when asking, "this week" from the first day of the week on this device.
  const weekStart = useWeekStart();
  const sorts = view.sorts.filter((sort) => fieldInUse(sort.field, columns));
  const filters = viewQueryFilters(view, columns, search, new Date(), weekStart);
  const manual = sorts.length === 0;
  const queryKey = JSON.stringify([sorts, filters, viewId]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `queryKey` stands for what it asks.
  const query = useMemo<ViewQuery>(
    () => ({ sorts, filters, trashed: false, ...(manual ? { manualView: viewId } : {}) }),
    [queryKey],
  );
  const groupBy = groupProperty(view, columns);
  const groups = useMemo(() => (groupBy ? groupsOf(groupBy) : null), [groupBy]);
  const grouped = groups !== null;
  const fields = useMemo(() => visibleFields(view, columns), [view, columns]);
  // Only columns with a calculation that fits their type ask the core.
  const calculated = useMemo(
    () =>
      [FIELD_TITLE, ...fields].filter((field) => {
        const kind = view.calculations[field];
        return isCalculation(kind) && calculationsFor(field, columns).includes(kind);
      }),
    [fields, view.calculations, columns],
  );
  const { summaries, refresh: refreshSummaries } = useColumnSummaries(
    collectionId,
    query,
    calculated,
    showError,
  );
  const {
    count: lineCount,
    empty,
    lineAt,
    ensure,
    refresh,
    showMore,
    indexOf,
    locate,
  } = useTableLines({
    collectionId,
    viewId,
    query,
    groups,
    folded: view.foldedGroups,
    hideEmpty: view.hideEmptyGroups,
    onError: showError,
  });
  const rowAt = (index: number) => {
    const line = lineAt(index);
    return line.kind === "row" ? line.row : undefined;
  };

  const showTrash = trashed !== null;
  const reloadTrash = useCallback(async () => {
    const shown = showTrashRef.current;
    const page = await queryView(
      collectionId,
      { sorts: [], filters: [], trashed: true },
      0,
      shown ? TRASH_PAGE : 0,
    );
    setTrashCount(page.total);
    if (shown) setTrashed(page.rows);
  }, [collectionId]);
  const showTrashRef = useRef(showTrash);
  showTrashRef.current = showTrash;

  const reload = useCallback(async () => {
    await refresh();
    await Promise.all([reloadTrash(), refreshSummaries()]);
  }, [refresh, reloadTrash, refreshSummaries]);

  // The rows ask for themselves when the table opens (useViewPages); after that, on every change.
  useEffect(() => {
    (changes > 0 ? reload() : reloadTrash()).catch(showError);
  }, [reload, reloadTrash, showError, changes]);

  // Values are converted by the saved schema: after a type changed, here or elsewhere, the rows
  // must come from that schema, not from the one the background indexer has seen so far.
  const schemaKey = columns.map((column) => `${column.id}:${column.type}`).join();
  useEffect(() => {
    if (!schemaKey) return;
    syncSchema(collectionId)
      .then(() => Promise.all([refresh(), refreshSummaries()]))
      .catch(showError);
  }, [schemaKey, collectionId, refresh, refreshSummaries, showError]);

  // Filled in below; a step that is undone later needs the table as it is then. Grouped, the record
  // is looked for: a changed value may have moved it to another group.
  const revealRow = useRef<(index: number, recordId?: string) => void>(() => undefined);
  const clearError = useCallback(() => {
    setError(null);
    setNotice(null);
  }, []);
  const change = useRecordChange(history, reload, showError, clearError);

  const onTitle = useCallback(
    (index: number, row: RecordRow, title: string) =>
      change(
        () => setRecordTitle(row.id, title),
        (previous) => ({
          undo: () => setRecordTitle(row.id, previous),
          redo: () => setRecordTitle(row.id, title),
          reveal: () => revealRow.current(index, row.id),
        }),
      ),
    [change],
  );
  const onValue = useCallback(
    (index: number, row: RecordRow, propertyId: string, value: CellValue | null) =>
      change(
        () => setRecordValue(row.id, propertyId, value),
        (previous) => ({
          undo: () => setRecordValue(row.id, propertyId, previous),
          redo: () => setRecordValue(row.id, propertyId, value),
          reveal: () => revealRow.current(index, row.id),
        }),
      ),
    [change],
  );
  const setInTrash = useCallback(
    (ids: string[], inTrash: boolean) =>
      change(
        () => trashRecords(ids, inTrash),
        () => ({
          undo: () => trashRecords(ids, !inTrash),
          redo: () => trashRecords(ids, inTrash),
        }),
      ),
    [change],
  );
  const onTrash = useCallback((row: RecordRow) => void setInTrash([row.id], true), [setInTrash]);

  const opener = useRef(onOpen);
  opener.current = onOpen;
  const onOpenRow = useCallback((row: RecordRow) => opener.current(row.id), []);

  const formats = useDateFormats();
  const formatTime = useMemo(() => momentFormatter(language, formats), [language, formats]);
  const calculationContext = useMemo(
    () => ({ language, t, formatTime }),
    [language, t, formatTime],
  );

  const count = lineCount ?? 0;
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => tableRowHeightPx,
    overscan: 10,
    scrollMargin: tableHeaderHeightPx,
    // The foot of the table covers the last line in sight.
    scrollPaddingEnd: tableRowHeightPx,
    // A row being edited stays, however far it scrolls away: what was typed must not get lost.
    rangeExtractor: (range) => {
      const indexes = defaultRangeExtractor(range);
      const focused = focusedIndex.current;
      if (focused === null || indexes.includes(focused) || focused >= count) return indexes;
      return [...indexes, focused].sort((a, b) => a - b);
    },
  });
  revealRow.current = (index, recordId) => {
    const at = grouped && recordId ? indexOf(recordId) : index;
    if (at >= 0) virtualizer.scrollToIndex(at);
  };
  const items = virtualizer.getVirtualItems();
  const first = items[0]?.index ?? 0;
  const last = items.at(-1)?.index ?? 0;
  useEffect(() => {
    if (count > 0) ensure(first, last, focusedIndex.current);
  }, [first, last, count, ensure]);

  /** A new record; in a group, with the group's value. */
  const newRecord = async (group?: RecordGroup) => {
    let created: string | null = null;
    await change(
      async () => {
        const record = await makeRecord(collectionId, doc, language);
        created = record?.id ?? null;
        if (created && groupBy && group?.value) {
          await setRecordValue(created, groupBy.id, group.value);
        }
      },
      () => {
        const ids = created ? [created] : [];
        return {
          undo: () => trashRecords(ids, true),
          redo: () => trashRecords(ids, false),
        };
      },
    );
    if (!created) return;
    // Where it stands depends on the order; with a filter or a search, it may not be in this view at
    // all and opens beside it instead.
    if (grouped) {
      const key = await locate(created).catch(() => null);
      if (key === null) {
        setNotice(t("collection.filteredOut"));
        onOpen(created, true);
        return;
      }
      if (doc && view.foldedGroups.includes(key)) setGroupFolded(doc, key, false, viewId);
      await refresh();
      setPendingFocus(created);
      return;
    }
    const at = await recordPosition(collectionId, query, created).catch(() => null);
    await refresh();
    if (at === null) {
      setNotice(t("collection.filteredOut"));
      onOpen(created, true);
    } else {
      revealRow.current(at);
      setFocusKey(created);
    }
  };

  // Grouped, the line of a new record is there once its group has answered.
  useEffect(() => {
    if (!pendingFocus) return;
    const at = indexOf(pendingFocus);
    if (at === -1) return;
    setPendingFocus(null);
    revealRow.current(at);
    const line = lineAt(at);
    if (line.kind === "row") setFocusKey(line.key);
  }, [pendingFocus, indexOf, lineAt]);

  // Another grouping starts at the top.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the grouping changes.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [groupBy?.id]);

  const onFold = useCallback(
    (key: string, folded: boolean) => {
      if (doc) setGroupFolded(doc, key, folded, viewId);
    },
    [doc, viewId],
  );
  const newRecordRef = useRef(newRecord);
  newRecordRef.current = newRecord;
  const onNewInGroup = useCallback((group: RecordGroup) => void newRecordRef.current(group), []);

  const fallbackWidth = (field: string) =>
    field === FIELD_CREATED || field === FIELD_CHANGED ? tableDateWidthPx : tableColumnWidthPx;
  const widthOf = (field: string, fallback: number) =>
    dragWidth?.field === field ? dragWidth.width : (view.widths[field] ?? fallback);
  const titleWidth = widthOf(FIELD_TITLE, tableTitleWidthPx);
  const fieldWidths = fields.map((field) => widthOf(field, fallbackWidth(field)));
  const template = [
    `${titleWidth}px`,
    ...fieldWidths.map((width) => `${width}px`),
    `${tableActionWidthPx}px`,
  ].join(" ");
  const fullWidth =
    titleWidth + fieldWidths.reduce((sum, width) => sum + width, 0) + tableActionWidthPx;

  const onSort = (event: MouseEvent, field: string) => {
    if (doc) setViewSorts(doc, nextSort(sorts, field, event.shiftKey), viewId);
    if (!event.shiftKey) scrollRef.current?.scrollTo({ top: 0 });
  };
  const onCalculation = (field: string, kind: Calculation | null) => {
    if (doc) setCalculation(doc, field, kind, viewId);
  };
  const onResize = (field: string, width: number) => setDragWidth({ field, width });
  const onResized = (field: string, width: number) => {
    if (doc) setColumnWidth(doc, field, width, viewId);
    setDragWidth(null);
  };
  const nameOfField = (field: string) => {
    if (field === FIELD_CREATED) return t("collection.created");
    if (field === FIELD_CHANGED) return t("collection.changed");
    return columns.find((column) => column.id === field)?.name ?? "";
  };
  const header = (field: string, name: string, fallback: number, pinned = false) => (
    <HeaderCell
      key={field}
      field={field}
      name={name}
      sorts={sorts}
      pinned={pinned}
      width={widthOf(field, fallback)}
      // Linked records give no order (D-145).
      onSort={columns.find((column) => column.id === field)?.type === RELATION ? null : onSort}
      onResize={onResize}
      onResized={onResized}
    />
  );

  // Moving rows by hand (DB-28): to the place between two rows, as on a board (D-74).
  const moveRow = (row: RecordRow, from: number, to: number) => {
    if (!doc) return;
    // `to` is the gap between two rows; the neighbors are looked for without the moved row.
    let beforeRow = rowAt(to - 1);
    let afterRow = rowAt(to);
    if (beforeRow?.id === row.id) beforeRow = rowAt(to - 2);
    if (afterRow?.id === row.id) afterRow = rowAt(to + 1);
    const cards: Card[] = [beforeRow, afterRow].filter((card): card is RecordRow => Boolean(card));
    const positions = positionsForDrop(cards, row.id, beforeRow ? 1 : 0, view.manualOrder);
    const previous = positionsBefore(positions, view.manualOrder);
    void change(
      () => writePositions(doc, collectionId, viewId, positions),
      () => ({
        undo: () => writePositions(doc, collectionId, viewId, previous),
        redo: () => writePositions(doc, collectionId, viewId, positions),
        reveal: () => revealRow.current(from),
      }),
    );
  };
  const onDragStart = useCallback(
    (event: DragEvent<HTMLElement>, row: RecordRow, index: number) => {
      event.dataTransfer.setData(ROW_TYPE, row.id);
      event.dataTransfer.effectAllowed = "move";
      draggedRow.current = { row, index };
    },
    [],
  );
  const onDragEnd = useCallback(() => {
    draggedRow.current = null;
    setDropAt(null);
  }, []);
  const rowsDropIndex = (event: DragEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(count, Math.round((event.clientY - box.top) / tableRowHeightPx)));
  };
  const moveRowRef = useRef(moveRow);
  moveRowRef.current = moveRow;
  const manualRef = useRef(manual);
  manualRef.current = manual;
  const groupedRef = useRef(grouped);
  groupedRef.current = grouped;
  const onMoveKeys = useCallback(
    (event: KeyboardEvent<HTMLElement>, row: RecordRow, index: number) => {
      if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      event.preventDefault();
      if (groupedRef.current || !manualRef.current) {
        setNotice(t(groupedRef.current ? "collection.groupedRows" : "collection.rowsSorted"));
        return;
      }
      moveRowRef.current(row, index, event.key === "ArrowUp" ? index - 1 : index + 2);
    },
    [t],
  );

  const trackFocus = (event: FocusEvent<HTMLDivElement>) => {
    const row = (event.target as HTMLElement).closest<HTMLElement>("[data-index]");
    focusedIndex.current = row ? Number(row.dataset.index) : null;
  };
  const trackBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) focusedIndex.current = null;
  };

  return (
    <Stack gap="xs">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: only notices where the focus is. */}
      <div ref={scrollRef} className={classes.tableScroll} onFocus={trackFocus} onBlur={trackBlur}>
        <table
          aria-label={t("collection.records")}
          aria-rowcount={count + 2}
          className={classes.table}
          style={{ width: fullWidth }}
        >
          <thead className={classes.headerRow}>
            <tr
              aria-rowindex={1}
              className={classes.headerLine}
              style={{ gridTemplateColumns: template, height: tableHeaderHeightPx }}
            >
              {header(FIELD_TITLE, t("collection.title"), tableTitleWidthPx, view.pinTitle)}
              {fields.map((field) => header(field, nameOfField(field), fallbackWidth(field)))}
              <th className={classes.headerCell} />
            </tr>
          </thead>
          <tbody
            className={classes.rows}
            style={{ height: virtualizer.getTotalSize() }}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes(ROW_TYPE)) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              setDropAt(rowsDropIndex(event));
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                setDropAt(null);
            }}
            onDrop={(event) => {
              event.preventDefault();
              const moving = draggedRow.current;
              const to = rowsDropIndex(event);
              draggedRow.current = null;
              setDropAt(null);
              if (moving) moveRow(moving.row, moving.index, to);
            }}
          >
            {dropAt !== null && (
              <tr className={classes.rowDropLine} style={{ top: dropAt * tableRowHeightPx }}>
                <td />
              </tr>
            )}
            {items.map((item) => {
              const line = lineAt(item.index);
              const top = item.start - tableHeaderHeightPx;
              if (line.kind === "group") {
                return (
                  <GroupHead
                    key={`group/${line.group.key}`}
                    group={line.group}
                    index={item.index}
                    top={top}
                    total={line.total}
                    folded={line.folded}
                    phased={groupBy?.type === "status"}
                    onFold={onFold}
                    onNew={onNewInGroup}
                  />
                );
              }
              if (line.kind === "more") {
                return (
                  <GroupMore
                    key={`more/${line.group.key}`}
                    group={line.group}
                    index={item.index}
                    top={top}
                    shown={line.shown}
                    total={line.total}
                    onMore={showMore}
                  />
                );
              }
              if (line.kind === "loading") {
                return (
                  <tr
                    key={item.key}
                    aria-rowindex={item.index + 2}
                    aria-busy
                    className={classes.row}
                    style={{ top }}
                  >
                    <td className={classes.placeholder} />
                  </tr>
                );
              }
              const { row } = line;
              return (
                <TableRow
                  key={line.key}
                  row={row}
                  index={item.index}
                  top={top}
                  doc={doc}
                  columns={columns}
                  fields={fields}
                  template={template}
                  pinned={view.pinTitle}
                  movable={manual && !grouped}
                  focusTitle={line.key === focusKey}
                  formatTime={formatTime}
                  onTitle={onTitle}
                  onValue={onValue}
                  onTrash={onTrash}
                  onOpen={onOpenRow}
                  onDragStart={onDragStart}
                  onDragEnd={onDragEnd}
                  onMoveKeys={onMoveKeys}
                />
              );
            })}
          </tbody>
          <CalculationRow
            rowIndex={count + 2}
            fields={fields}
            columns={columns}
            template={template}
            pinned={view.pinTitle}
            calculations={view.calculations}
            summaries={summaries}
            nameOf={nameOfField}
            context={calculationContext}
            onChange={onCalculation}
          />
        </table>
      </div>
      {empty && <Text className={classes.muted}>{t(emptyViewText(search, filters))}</Text>}
      <Group gap="xs">
        <Button
          size="xs"
          variant="default"
          leftSection={<Plus size={14} />}
          onClick={() => void newRecord()}
        >
          {t("collection.newRecord")}
        </Button>
        {trashCount > 0 && (
          <Button
            size="xs"
            variant="subtle"
            onClick={() => {
              if (showTrash) {
                setTrashed(null);
              } else {
                showTrashRef.current = true;
                reloadTrash().catch(showError);
              }
            }}
          >
            {t("collection.trash", { count: trashCount })}
          </Button>
        )}
      </Group>
      {trashed && trashed.length > 0 && (
        <ul className={classes.list} aria-label={t("collection.trashList")}>
          {trashed.map((row) => (
            <li key={row.id} className={classes.trashed}>
              <Text size="sm">{row.title || t("editor.titlePlaceholder")}</Text>
              <Button
                size="compact-xs"
                variant="subtle"
                leftSection={<RotateCcw size={12} />}
                onClick={() => void setInTrash([row.id], false)}
              >
                {t("collection.restore")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {trashed && trashCount > trashed.length && (
        <Text size="xs" className={classes.muted}>
          {t("collection.trashMore", { shown: trashed.length, count: trashCount })}
        </Text>
      )}
      {notice && (
        <Text role="status" size="sm" className={classes.muted}>
          {notice}
        </Text>
      )}
      {error && (
        <Text role="alert" size="sm" c="var(--bw-danger)">
          {error}
        </Text>
      )}
    </Stack>
  );
}
