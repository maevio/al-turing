// The board of a collection (DB-19, BH-DND-12): cards grouped by a select or status property.
// Dragging a card to another column changes its value; within a column it changes the order only if
// the board is sorted by hand. Everything also works from the keyboard: Alt + arrow keys on a card.
// Grouped by a status, the columns follow its phases and the board shows how much is done (DB-08).
import { ActionIcon, Button, Group, Select, Stack, Text, TextInput } from "@mantine/core";
import { GripVertical, PanelRightOpen, Plus, Trash2 } from "lucide-react";
import {
  type DragEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type * as Y from "yjs";
import {
  type CellValue,
  type RecordRow,
  recordPosition,
  setRecordTitle,
  setRecordValue,
  trashRecords,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { useWeekStart } from "../../ui/weekStart";
import type { ActionHistory } from "./actionHistory";
import { positionsForDrop } from "./boardMove";
import { CardValue, cardValueOf } from "./CardValue";
import classes from "./collections.module.css";
import { forBoard, groupName, groupsOf, NO_VALUE_GROUP } from "./groups";
import { OptionChip } from "./OptionPicker";
import { positionsBefore, writePositions } from "./positions";
import { makeRecord } from "./recordTemplates";
import { addOption, PHASES, type Property } from "./schema";
import { type GroupRows, useGroupRows } from "./useGroupRows";
import { useRecordChange } from "./useRecordChange";
import { TextField } from "./ValueCell";
import { setBoardProperty, type ViewState, visibleFields } from "./view";
import { fieldInUse } from "./viewFilters";
import { viewQueryFilters } from "./viewSearch";

const CARD_TYPE = "application/x-notiz-card";
const CARD_VALUES = 4;
/** How many cards a column shows at first, and how many more each time. */
const BOARD_PAGE = 50;
// A board does not fold its columns.
const NOT_FOLDED: string[] = [];

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

interface Props {
  collectionId: string;
  doc: Y.Doc;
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

interface CardProps {
  row: RecordRow;
  properties: Property[];
  focused: boolean;
  onDragStart: (event: DragEvent<HTMLElement>, row: RecordRow) => void;
  onDragEnd: () => void;
  onKeys: (event: KeyboardEvent<HTMLElement>, row: RecordRow) => void;
  onTitle: (row: RecordRow, title: string) => Promise<void>;
  onTrash: (row: RecordRow) => void;
  onOpen: (row: RecordRow) => void;
}

function BoardCard({
  row,
  properties,
  focused,
  onDragStart,
  onDragEnd,
  onKeys,
  onTitle,
  onTrash,
  onOpen,
}: CardProps) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const title = row.title || t("editor.titlePlaceholder");
  const element = useRef<HTMLLIElement>(null);
  // A card that was just moved or created keeps the focus, wherever it ended up. So does one whose
  // title was finished with Enter.
  const backToCard = useRef(false);
  useEffect(() => {
    if (focused) element.current?.focus();
  }, [focused]);
  useEffect(() => {
    if (!editing && backToCard.current) element.current?.focus();
    backToCard.current = false;
  }, [editing]);
  const shown = properties
    .flatMap((property) => {
      const value = cardValueOf(row, property);
      return value ? [{ property, value }] : [];
    })
    .slice(0, CARD_VALUES);
  return (
    <li
      ref={element}
      className={classes.card}
      data-card-id={row.id}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: cards are moved with the keyboard.
      tabIndex={0}
      aria-label={t("collection.board.card", { title })}
      draggable={!editing}
      onDragStart={(event) => onDragStart(event, row)}
      onDragEnd={onDragEnd}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) {
          if (event.key === "Enter") backToCard.current = true;
        } else if (event.key === "Enter") {
          event.preventDefault();
          setEditing(true);
        } else {
          onKeys(event, row);
        }
      }}
    >
      <div className={classes.cardHead}>
        <GripVertical size={14} className={classes.cardGrip} aria-hidden />
        {editing ? (
          <TextField
            label={t("collection.recordTitle")}
            placeholder={t("editor.titlePlaceholder")}
            value={row.title}
            autoFocus
            onCommit={(text) => onTitle(row, text).finally(() => setEditing(false))}
            onLeave={() => setEditing(false)}
          />
        ) : (
          // Not a button: WebKit does not start a drag on one, and the title is most of the card.
          // biome-ignore lint/a11y/useKeyWithClickEvents: Enter on the card does the same.
          // biome-ignore lint/a11y/noStaticElementInteractions: see above.
          <span className={classes.cardTitle} onClick={() => setEditing(true)}>
            {title}
          </span>
        )}
        <ActionIcon
          variant="subtle"
          size="sm"
          aria-label={t("collection.openRecord", { title })}
          onClick={() => onOpen(row)}
        >
          <PanelRightOpen size={14} />
        </ActionIcon>
        <ActionIcon
          variant="subtle"
          size="sm"
          aria-label={t("collection.trashRecord", { title })}
          onClick={() => onTrash(row)}
        >
          <Trash2 size={14} />
        </ActionIcon>
      </div>
      {shown.map(({ property, value }) => (
        <div key={property.id} className={classes.cardValue}>
          <Text size="xs" className={classes.muted} span>
            {property.name}
          </Text>
          <CardValue property={property} value={value} links={row.links?.[property.id]} />
        </div>
      ))}
    </li>
  );
}

export function BoardView({
  collectionId,
  doc,
  columns: properties,
  viewId,
  view,
  history,
  onOpen,
  changes,
  search,
}: Props) {
  const { t, language } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ column: string; index: number } | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [newColumn, setNewColumn] = useState("");
  const dragged = useRef<{ id: string; column: string } | null>(null);

  const showError = useCallback(
    (failure: unknown) => setError(t("collection.error", { message: messageOf(failure) })),
    [t],
  );
  const groupable = useMemo(() => properties.filter(forBoard), [properties]);
  const group =
    groupable.find((property) => property.id === view.boardProperty) ?? groupable[0] ?? null;
  const phased = group?.type === "status";
  // The columns: without a selection first, then one per option (groups.ts).
  const groups = useMemo(() => (group ? groupsOf(group) : null), [group]);
  // Filters and sorts on a deleted property wait until it comes back.
  const weekStart = useWeekStart();
  const sorts = view.sorts.filter((sort) => fieldInUse(sort.field, properties));
  const filters = viewQueryFilters(view, properties, search, new Date(), weekStart);
  const manual = sorts.length === 0;
  const {
    groups: columns,
    reload,
    showMore,
  } = useGroupRows({
    collectionId,
    groups,
    sorts,
    filters,
    manualView: viewId,
    folded: NOT_FOLDED,
    pageSize: BOARD_PAGE,
    onError: showError,
  });
  useEffect(() => {
    if (changes > 0) reload().catch(showError);
  }, [changes, reload, showError]);
  const clearMessages = useCallback(() => {
    setError(null);
    setHint(null);
  }, []);
  const change = useRecordChange(history, reload, showError, clearMessages);

  const moveCard = (row: RecordRow, from: GroupRows, to: GroupRows, index: number) => {
    if (!group) return;
    const sameColumn = from.group.key === to.group.key;
    if (sameColumn && !manual) {
      setHint(t("collection.board.sorted"));
      return;
    }
    const value: CellValue | null = to.group.value;
    const others = to.rows.filter((card) => card.id !== row.id);
    const positions = manual ? positionsForDrop(others, row.id, index, view.manualOrder) : {};
    const before = positionsBefore(positions, view.manualOrder);
    const write = (next: Record<string, number | null>) =>
      writePositions(doc, collectionId, viewId, next);
    setFocusId(null);
    void change(
      async () => {
        const previous = sameColumn ? null : await setRecordValue(row.id, group.id, value);
        await write(positions);
        return previous;
      },
      (previous) => ({
        undo: async () => {
          if (!sameColumn) await setRecordValue(row.id, group.id, previous);
          await write(before);
        },
        redo: async () => {
          if (!sameColumn) await setRecordValue(row.id, group.id, value);
          await write(positions);
        },
      }),
    ).then(() => setFocusId(row.id));
  };

  const columnElement = (event: DragEvent<HTMLElement>) => event.currentTarget;
  const dropIndex = (event: DragEvent<HTMLElement>): number => {
    const cards = [...columnElement(event).querySelectorAll<HTMLElement>("[data-card-id]")].filter(
      (card) => card.dataset.cardId !== dragged.current?.id,
    );
    const at = cards.findIndex((card) => {
      const box = card.getBoundingClientRect();
      return event.clientY < box.top + box.height / 2;
    });
    return at === -1 ? cards.length : at;
  };

  const onDropCard = (event: DragEvent<HTMLElement>, to: GroupRows) => {
    event.preventDefault();
    const moving = dragged.current;
    const index = dropIndex(event);
    setDrop(null);
    dragged.current = null;
    if (!moving) return;
    const from = columns.find((column) => column.group.key === moving.column);
    const row = from?.rows.find((card) => card.id === moving.id);
    if (from && row) moveCard(row, from, to, index);
  };

  const onKeys = (event: KeyboardEvent<HTMLElement>, row: RecordRow, column: GroupRows) => {
    if (!event.altKey) return;
    const at = columns.indexOf(column);
    const index = column.rows.findIndex((card) => card.id === row.id);
    const toColumn = (target: GroupRows | undefined) => {
      if (target) moveCard(row, column, target, target.rows.length);
    };
    if (event.key === "ArrowLeft") toColumn(columns[at - 1]);
    else if (event.key === "ArrowRight") toColumn(columns[at + 1]);
    else if (event.key === "ArrowUp" && index > 0) moveCard(row, column, column, index - 1);
    else if (event.key === "ArrowDown" && index < column.rows.length - 1) {
      moveCard(row, column, column, index + 1);
    } else return;
    event.preventDefault();
  };

  const onTitle = (row: RecordRow, title: string) =>
    title === row.title
      ? Promise.resolve()
      : change(
          () => setRecordTitle(row.id, title),
          (previous) => ({
            undo: () => setRecordTitle(row.id, previous),
            redo: () => setRecordTitle(row.id, title),
          }),
        );
  const onTrash = (row: RecordRow) =>
    void change(
      () => trashRecords([row.id], true),
      () => ({
        undo: () => trashRecords([row.id], false),
        redo: () => trashRecords([row.id], true),
      }),
    );
  const newCard = (column: GroupRows) => {
    if (!group) return;
    const value: CellValue | null = column.group.value;
    let created: string | null = null;
    void change(
      async () => {
        const record = await makeRecord(collectionId, doc, language);
        created = record?.id ?? null;
        if (created && value) await setRecordValue(created, group.id, value);
      },
      () => {
        const ids = created ? [created] : [];
        return {
          undo: () => trashRecords(ids, true),
          redo: () => trashRecords(ids, false),
        };
      },
    ).then(async () => {
      if (!created) return;
      // With a filter or a search, the new card may not be on the board: then it opens beside it.
      const position =
        filters.length === 0
          ? 0
          : await recordPosition(collectionId, { sorts, filters, trashed: false }, created).catch(
              () => null,
            );
      if (position !== null) {
        setFocusId(created);
        return;
      }
      setHint(t("collection.filteredOut"));
      onOpen(created, true);
    });
  };

  const addColumn = () => {
    const name = newColumn.trim();
    if (!name || !group) return;
    addOption(doc, group.id, name, phased ? PHASES[0] : undefined);
    setNewColumn("");
  };

  const cardProperties = visibleFields(view, properties).flatMap((field) => {
    const property = properties.find((candidate) => candidate.id === field);
    return property && property.id !== group?.id ? [property] : [];
  });

  if (!group) {
    return <Text className={classes.muted}>{t("collection.board.noProperty")}</Text>;
  }
  const count = new Intl.NumberFormat(language);
  // From the counts of the columns: nothing extra to ask for. Without a value is not done.
  const all = columns.reduce((sum, column) => sum + column.total, 0);
  const done = columns
    .filter((column) => column.group.option?.phase === "done")
    .reduce((sum, column) => sum + column.total, 0);
  const progress = t("collection.board.progress", {
    done: count.format(done),
    count: count.format(all),
  });
  return (
    <Stack gap="xs">
      <Group gap="md" align="flex-end">
        <Select
          size="xs"
          label={t("collection.board.groupBy")}
          value={group.id}
          allowDeselect={false}
          onChange={(value) => value && setBoardProperty(doc, value, viewId)}
          data={groupable.map((property) => ({ value: property.id, label: property.name }))}
        />
        {phased && columns.length > 0 && (
          <div className={classes.progress}>
            <Text size="xs" className={classes.muted}>
              {progress}
            </Text>
            <div
              className={classes.barTrack}
              role="progressbar"
              aria-label={t("collection.board.progressLabel")}
              aria-valuetext={progress}
              aria-valuemin={0}
              aria-valuemax={all}
              aria-valuenow={done}
            >
              <div
                className={classes.bar}
                style={{ width: `${all === 0 ? 0 : (done / all) * 100}%` }}
              />
            </div>
          </div>
        )}
      </Group>
      <section className={classes.board} aria-label={t("collection.board")}>
        {columns.map((column) => {
          const key = column.group.key;
          const name = groupName(column.group, t);
          let placeAmongOthers = 0;
          return (
            <section
              key={key}
              className={classes.boardColumn}
              aria-label={t("collection.board.column", { name })}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes(CARD_TYPE)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setDrop({ column: key, index: dropIndex(event) });
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setDrop(null);
                }
              }}
              onDrop={(event) => onDropCard(event, column)}
            >
              <div className={classes.boardHeader}>
                {key === NO_VALUE_GROUP ? (
                  <Text size="sm" className={classes.muted}>
                    {name}
                  </Text>
                ) : (
                  <OptionChip option={column.group.option ?? undefined} phased={phased} />
                )}
                <Text size="xs" className={classes.muted}>
                  {count.format(column.total)}
                </Text>
              </div>
              <ul className={classes.cards}>
                {column.rows.map((row) => {
                  // The dragged card stays in place, dimmed: WebKit ends a drag whose card leaves
                  // the page. The line counts only the other cards.
                  const isDragged = row.id === dragged.current?.id;
                  const place = isDragged ? -1 : placeAmongOthers++;
                  return (
                    <div key={row.id} className={classes.cardSlot} data-dragged={isDragged}>
                      {drop?.column === key && drop.index === place && (
                        <div className={classes.dropLine} />
                      )}
                      <BoardCard
                        row={row}
                        properties={cardProperties}
                        focused={row.id === focusId}
                        onDragStart={(event, card) => {
                          event.dataTransfer.setData(CARD_TYPE, card.id);
                          event.dataTransfer.effectAllowed = "move";
                          dragged.current = { id: card.id, column: key };
                        }}
                        onDragEnd={() => {
                          dragged.current = null;
                          setDrop(null);
                        }}
                        onKeys={(event, card) => onKeys(event, card, column)}
                        onTitle={onTitle}
                        onTrash={onTrash}
                        onOpen={(card) => onOpen(card.id)}
                      />
                    </div>
                  );
                })}
                {drop?.column === key && drop.index >= placeAmongOthers && (
                  <div className={classes.dropLine} />
                )}
              </ul>
              {column.total > column.rows.length && (
                <Button size="compact-xs" variant="subtle" onClick={() => showMore(key)}>
                  {t("collection.board.more", {
                    shown: count.format(column.rows.length),
                    count: count.format(column.total),
                  })}
                </Button>
              )}
              <Button
                size="compact-xs"
                variant="subtle"
                leftSection={<Plus size={12} />}
                aria-label={t("collection.board.newCard", { name })}
                onClick={() => newCard(column)}
              >
                {t("collection.newRecord")}
              </Button>
            </section>
          );
        })}
        <div className={classes.boardColumn}>
          <TextInput
            size="xs"
            aria-label={t("collection.board.newColumn")}
            placeholder={t("collection.board.newColumn")}
            data-dirty={newColumn !== ""}
            value={newColumn}
            onChange={(event) => setNewColumn(event.currentTarget.value)}
            onBlur={addColumn}
            onKeyDown={(event) => {
              if (event.key === "Enter") addColumn();
            }}
          />
        </div>
      </section>
      {hint && (
        <Text role="status" size="sm" className={classes.muted}>
          {hint}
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
