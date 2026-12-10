// Parts of the table of a collection: a row and a column header. Rows are memoized, so that
// scrolling does not render the rows that stay in sight again.
import { ActionIcon } from "@mantine/core";
import { ArrowDown, ArrowUp, GripVertical, PanelRightOpen, Trash2 } from "lucide-react";
import {
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  memo,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type * as Y from "yjs";
import type { CellValue, RecordRow } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { tableColumnMinWidthPx } from "../../ui/tokens";
import classes from "./collections.module.css";
import type { Property } from "./schema";
import { TextField, ValueCell } from "./ValueCell";
import { FIELD_CHANGED, FIELD_CREATED, type ViewSort } from "./view";

interface RowProps {
  row: RecordRow;
  index: number;
  top: number;
  doc: Y.Doc | null;
  columns: Property[];
  fields: string[];
  template: string;
  pinned: boolean;
  /** Without an order set, rows can be moved by hand. */
  movable: boolean;
  focusTitle: boolean;
  formatTime: (ms: number) => string;
  onTitle: (index: number, row: RecordRow, title: string) => Promise<void>;
  onValue: (
    index: number,
    row: RecordRow,
    propertyId: string,
    value: CellValue | null,
  ) => Promise<void>;
  onTrash: (row: RecordRow) => void;
  onOpen: (row: RecordRow) => void;
  onDragStart: (event: DragEvent<HTMLElement>, row: RecordRow, index: number) => void;
  onDragEnd: () => void;
  onMoveKeys: (event: KeyboardEvent<HTMLElement>, row: RecordRow, index: number) => void;
}

export const TableRow = memo(function TableRow({
  row,
  index,
  top,
  doc,
  columns,
  fields,
  template,
  pinned,
  movable,
  focusTitle,
  formatTime,
  onTitle,
  onValue,
  onTrash,
  onOpen,
  onDragStart,
  onDragEnd,
  onMoveKeys,
}: RowProps) {
  const { t } = useI18n();
  const shownTitle = row.title || t("editor.titlePlaceholder");
  return (
    <tr
      aria-rowindex={index + 2}
      data-index={index}
      className={classes.row}
      style={{ top, gridTemplateColumns: template }}
      onKeyDown={(event) => onMoveKeys(event, row, index)}
    >
      <td className={`${classes.cell} ${pinned ? classes.titleCell : ""}`}>
        {movable && (
          // biome-ignore lint/a11y/noStaticElementInteractions: with the keyboard: Alt + arrow keys.
          <span
            className={classes.rowGrip}
            draggable
            onDragStart={(event) => onDragStart(event, row, index)}
            onDragEnd={onDragEnd}
          >
            <GripVertical size={14} aria-hidden />
          </span>
        )}
        <TextField
          label={t("collection.recordTitle")}
          placeholder={t("editor.titlePlaceholder")}
          value={row.title}
          autoFocus={focusTitle}
          onCommit={(title) => onTitle(index, row, title)}
        />
        <ActionIcon
          variant="subtle"
          size="sm"
          className={classes.openRecord}
          aria-label={t("collection.openRecord", { title: shownTitle })}
          onClick={() => onOpen(row)}
        >
          <PanelRightOpen size={14} />
        </ActionIcon>
      </td>
      {fields.map((field) => {
        if (field === FIELD_CREATED || field === FIELD_CHANGED) {
          return (
            <td key={field} className={`${classes.cell} ${classes.date}`}>
              {formatTime(field === FIELD_CREATED ? row.createdAt : row.updatedAt)}
            </td>
          );
        }
        const column = columns.find((candidate) => candidate.id === field);
        if (!column || !doc) return <td key={field} className={classes.cell} />;
        const names = { property: column.name, record: shownTitle };
        return (
          <td key={field} className={classes.cell}>
            <ValueCell
              doc={doc}
              property={column}
              value={row.values[column.id]}
              links={row.links?.[column.id]}
              label={t("collection.cell", names)}
              endLabel={t("collection.dateEnd", names)}
              onSave={(value) => onValue(index, row, column.id, value)}
            />
          </td>
        );
      })}
      <td className={classes.cell}>
        <ActionIcon
          variant="subtle"
          size="sm"
          aria-label={t("collection.trashRecord", { title: shownTitle })}
          onClick={() => onTrash(row)}
        >
          <Trash2 size={14} />
        </ActionIcon>
      </td>
    </tr>
  );
});

export function HeaderCell({
  field,
  name,
  sorts,
  width,
  pinned,
  onSort,
  onResize,
  onResized,
}: {
  field: string;
  name: string;
  sorts: ViewSort[];
  width: number;
  pinned?: boolean;
  /** `null` for a column that cannot be sorted by. */
  onSort: ((event: MouseEvent, field: string) => void) | null;
  onResize: (field: string, width: number) => void;
  onResized: (field: string, width: number) => void;
}) {
  const { t } = useI18n();
  const place = sorts.findIndex((candidate) => candidate.field === field);
  const sort = sorts[place];
  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const handle = event.currentTarget;
    const startX = event.clientX;
    let current = width;
    handle.setPointerCapture(event.pointerId);
    const move = (moved: PointerEvent) => {
      current = Math.max(tableColumnMinWidthPx, Math.round(width + moved.clientX - startX));
      onResize(field, current);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      if (current !== width) onResized(field, current);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };
  return (
    <th
      aria-label={name}
      aria-sort={sort ? (sort.descending ? "descending" : "ascending") : "none"}
      className={`${classes.headerCell} ${pinned ? classes.titleHeader : ""}`}
    >
      <button
        type="button"
        className={classes.sortButton}
        disabled={onSort === null}
        onClick={(event) => onSort?.(event, field)}
      >
        <span className={classes.headerName}>{name}</span>
        {sort && (sort.descending ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
        {sort && sorts.length > 1 && <span>{place + 1}</span>}
      </button>
      {/* biome-ignore lint/a11y/useSemanticElements: a column edge, not a horizontal rule. */}
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={t("collection.columnWidth", { name })}
        aria-valuemin={tableColumnMinWidthPx}
        aria-valuenow={width}
        className={classes.resizeHandle}
        onPointerDown={startResize}
        onKeyDown={(event) => {
          const step = event.key === "ArrowLeft" ? -16 : event.key === "ArrowRight" ? 16 : 0;
          if (!step) return;
          event.preventDefault();
          onResized(field, Math.max(tableColumnMinWidthPx, width + step));
        }}
      />
    </th>
  );
}
