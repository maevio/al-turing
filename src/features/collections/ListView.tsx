// The list of a collection (DB-20): one compact line per record with its title and the values the
// view shows, grouped like a table if the view says so. A click on a line opens the record beside the
// view, and so does a new record: its title is written there. Only the lines in sight exist.
import { ActionIcon, Button, Group, Stack, Text } from "@mantine/core";
import { useVirtualizer } from "@tanstack/react-virtual";
import { FileText, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type * as Y from "yjs";
import { type RecordRow, setRecordValue, trashRecords, type ViewQuery } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { momentFormatter, useDateFormats } from "../../ui/dateFormat";
import { tableRowHeightPx } from "../../ui/tokens";
import { useWeekStart } from "../../ui/weekStart";
import type { ActionHistory } from "./actionHistory";
import { CardValue, cardValueOf } from "./CardValue";
import classes from "./collections.module.css";
import { groupProperty } from "./GroupPanel";
import { groupsOf, type RecordGroup } from "./groups";
import { makeRecord } from "./recordTemplates";
import type { Property } from "./schema";
import { GroupHead, GroupMore } from "./TableGroupRows";
import { syncSchema } from "./typeChange";
import { useRecordChange } from "./useRecordChange";
import { useTableLines } from "./useTableLines";
import {
  FIELD_CHANGED,
  FIELD_CREATED,
  setGroupFolded,
  type ViewState,
  visibleFields,
} from "./view";
import { fieldInUse } from "./viewFilters";
import { emptyViewText, viewQueryFilters } from "./viewSearch";

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

interface Props {
  collectionId: string;
  doc: Y.Doc;
  columns: Property[];
  viewId: string;
  view: ViewState;
  history: ActionHistory;
  /** Opens a record beside the view (DB-32); a new one with its title ready for typing. */
  onOpen: (recordId: string, created?: boolean) => void;
  /** Changes when something this view shows changed elsewhere. */
  changes: number;
  /** The words typed into the search of the view (DB-35). */
  search: string;
}

interface LineProps {
  row: RecordRow;
  fields: string[];
  columns: Property[];
  index: number;
  top: number;
  count: number;
  formatTime: (ms: number) => string;
  onOpen: (row: RecordRow) => void;
  onTrash: (row: RecordRow) => void;
}

function ListLine({
  row,
  fields,
  columns,
  index,
  top,
  count,
  formatTime,
  onOpen,
  onTrash,
}: LineProps) {
  const { t } = useI18n();
  const title = row.title || t("editor.titlePlaceholder");
  const values = fields.flatMap((field) => {
    if (field === FIELD_CREATED || field === FIELD_CHANGED) {
      const name = t(field === FIELD_CREATED ? "collection.created" : "collection.changed");
      const ms = field === FIELD_CREATED ? row.createdAt : row.updatedAt;
      return [{ field, name, shown: <span>{formatTime(ms)}</span> }];
    }
    const property = columns.find((column) => column.id === field);
    const value = property && cardValueOf(row, property);
    if (!property || !value) return [];
    // A box that is not ticked says nothing in a short line; a ticked one says what it stands for.
    if (value.t === "checkbox") {
      return value.v ? [{ field, name: property.name, shown: <span>✓ {property.name}</span> }] : [];
    }
    return [
      {
        field,
        name: property.name,
        shown: <CardValue property={property} value={value} links={row.links?.[field]} />,
      },
    ];
  });
  return (
    <li
      className={classes.listLine}
      style={{ top }}
      data-index={index}
      aria-posinset={index + 1}
      aria-setsize={count}
    >
      <button
        type="button"
        className={classes.listTitle}
        aria-label={t("collection.openRecord", { title })}
        onClick={() => onOpen(row)}
      >
        <FileText size={14} aria-hidden className={classes.muted} />
        <span className={classes.listTitleText}>{title}</span>
      </button>
      <span className={classes.listValues}>
        {values.map(({ field, name, shown }) => (
          <span key={field} className={classes.listValue} title={name}>
            {shown}
          </span>
        ))}
      </span>
      <ActionIcon
        variant="subtle"
        size="sm"
        aria-label={t("collection.trashRecord", { title })}
        onClick={() => onTrash(row)}
      >
        <Trash2 size={14} />
      </ActionIcon>
    </li>
  );
}

export function ListView({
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
  const scrollRef = useRef<HTMLDivElement>(null);
  const showError = useCallback(
    (failure: unknown) => setError(t("collection.error", { message: messageOf(failure) })),
    [t],
  );
  // As in the table: filters and sorts on a deleted property wait until it comes back.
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
  const fields = useMemo(() => visibleFields(view, columns), [view, columns]);
  const {
    count: lineCount,
    empty,
    lineAt,
    ensure,
    refresh,
    showMore,
  } = useTableLines({
    collectionId,
    viewId,
    query,
    groups,
    folded: view.foldedGroups,
    hideEmpty: view.hideEmptyGroups,
    onError: showError,
  });

  useEffect(() => {
    if (changes > 0) refresh().catch(showError);
  }, [changes, refresh, showError]);
  // Values are converted by the saved schema (see the table).
  const schemaKey = columns.map((column) => `${column.id}:${column.type}`).join();
  useEffect(() => {
    if (!schemaKey) return;
    syncSchema(collectionId).then(refresh).catch(showError);
  }, [schemaKey, collectionId, refresh, showError]);
  const clearError = useCallback(() => setError(null), []);
  const change = useRecordChange(history, refresh, showError, clearError);

  const formats = useDateFormats();
  const formatTime = useMemo(() => momentFormatter(language, formats), [language, formats]);

  const count = lineCount ?? 0;
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => tableRowHeightPx,
    overscan: 10,
  });
  const items = virtualizer.getVirtualItems();
  const setSize = { size: count };
  const first = items[0]?.index ?? 0;
  const last = items.at(-1)?.index ?? 0;
  useEffect(() => {
    if (count > 0) ensure(first, last, null);
  }, [first, last, count, ensure]);

  const onTrash = (row: RecordRow) =>
    void change(
      () => trashRecords([row.id], true),
      () => ({
        undo: () => trashRecords([row.id], false),
        redo: () => trashRecords([row.id], true),
      }),
    );
  /** A new record, in a group with the group's value; it opens beside the list for its title. */
  const newRecord = (group?: RecordGroup) => {
    let created: string | null = null;
    void change(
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
    ).then(() => {
      if (!created) return;
      if (group && view.foldedGroups.includes(group.key)) {
        setGroupFolded(doc, group.key, false, viewId);
      }
      onOpen(created, true);
    });
  };
  const onFold = (key: string, folded: boolean) => setGroupFolded(doc, key, folded, viewId);

  return (
    <Stack gap="xs">
      {empty ? (
        <Text className={classes.muted}>{t(emptyViewText(search, filters))}</Text>
      ) : (
        <div ref={scrollRef} className={classes.listScroll}>
          <ul
            aria-label={t("collection.records")}
            className={classes.list}
            style={{ height: virtualizer.getTotalSize() }}
          >
            {items.map((item) => {
              const line = lineAt(item.index);
              if (line.kind === "group") {
                return (
                  <GroupHead
                    key={`group/${line.group.key}`}
                    list={setSize}
                    group={line.group}
                    index={item.index}
                    top={item.start}
                    total={line.total}
                    folded={line.folded}
                    phased={groupBy?.type === "status"}
                    onFold={onFold}
                    onNew={newRecord}
                  />
                );
              }
              if (line.kind === "more") {
                return (
                  <GroupMore
                    key={`more/${line.group.key}`}
                    list={setSize}
                    group={line.group}
                    index={item.index}
                    top={item.start}
                    shown={line.shown}
                    total={line.total}
                    onMore={showMore}
                  />
                );
              }
              if (line.kind === "row") {
                return (
                  <ListLine
                    key={line.key}
                    row={line.row}
                    fields={fields}
                    columns={columns}
                    index={item.index}
                    top={item.start}
                    count={count}
                    formatTime={formatTime}
                    onOpen={(row) => onOpen(row.id)}
                    onTrash={onTrash}
                  />
                );
              }
              return (
                <li
                  key={`loading/${item.index}`}
                  className={classes.listLine}
                  style={{ top: item.start }}
                  aria-busy
                />
              );
            })}
          </ul>
        </div>
      )}
      <Group>
        <Button
          size="compact-sm"
          variant="subtle"
          leftSection={<Plus size={14} />}
          onClick={() => newRecord()}
        >
          {t("collection.newRecord")}
        </Button>
      </Group>
      {error && (
        <Text role="alert" size="sm" c="var(--bw-danger)">
          {error}
        </Text>
      )}
    </Stack>
  );
}
