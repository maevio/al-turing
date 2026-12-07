// Two states of a page side by side (OFF-03, D-62): one row per block, edited words marked, long
// unchanged stretches folded away. Blocks of the left state can be brought back one at a time.
import { Button, Text } from "@mantine/core";
import { Undo2 } from "lucide-react";
import { type CSSProperties, type ReactNode, useMemo, useState } from "react";
import { isCalloutKind } from "../../core/ydoc/pageFormat";
import { useI18n } from "../../i18n/I18nProvider";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import classes from "./CompareView.module.css";
import {
  type Block,
  compareBlocks,
  diffWords,
  foldUnchanged,
  type Piece,
  pageBlocks,
  type Row,
  summarize,
} from "./compare";

/** Unchanged blocks shown above and below each change. */
const CONTEXT = 1;

interface Props {
  before: Uint8Array;
  after: Uint8Array;
  beforeLabel: string;
  afterLabel: string;
  /** Present when the right side is the page as it is now: blocks of the left can be brought back. */
  onRestoreBlock?: (blockId: string) => void;
  busy?: boolean;
}

export function CompareView({
  before,
  after,
  beforeLabel,
  afterLabel,
  onRestoreBlock,
  busy,
}: Props) {
  const { t } = useI18n();
  const { pages } = useWorkspace();
  const pageTitle = useMemo(
    () => (pageId: string) => {
      const page = pages.get(pageId);
      return page ? page.title || t("editor.titlePlaceholder") : t("pageRef.missing");
    },
    [pages, t],
  );
  const rows = useMemo(
    () => compareBlocks(pageBlocks(before, pageTitle), pageBlocks(after, pageTitle)),
    [before, after, pageTitle],
  );
  // Unfolded stretches belong to one comparison; new rows (after bringing a block back) start folded.
  const [unfolded, setUnfolded] = useState<{ rows: Row[]; indices: ReadonlySet<number> }>({
    rows,
    indices: new Set(),
  });
  const open = unfolded.rows === rows ? unfolded.indices : new Set<number>();

  const summary = summarize(rows);
  const parts = (
    [
      ["changed", "compare.countChanged"],
      ["removed", "compare.countRemoved"],
      ["added", "compare.countAdded"],
      ["moved", "compare.countMoved"],
    ] as const
  )
    .filter(([kind]) => summary[kind] > 0)
    .map(([kind, key]) => t(key, { count: summary[kind] }));
  const unfold = (from: number, count: number) => {
    const indices = new Set(open);
    for (let index = from; index < from + count; index++) indices.add(index);
    setUnfolded({ rows, indices });
  };

  return (
    <div className={classes.compare}>
      <Text size="sm" role="status" className={classes.summary}>
        {parts.length === 0 ? t("compare.none") : parts.join(" · ")}
      </Text>
      <table className={classes.table} aria-label={t("compare.table")}>
        <thead>
          <tr>
            <th scope="col">{beforeLabel}</th>
            <th scope="col">{afterLabel}</th>
          </tr>
        </thead>
        <tbody>
          {foldUnchanged(rows, CONTEXT, open).map((item) =>
            item.kind === "folded" ? (
              <tr key={`folded-${item.from}`}>
                <td colSpan={2} className={classes.folded}>
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    onClick={() => unfold(item.from, item.count)}
                  >
                    {item.count === 1
                      ? t("compare.foldedOne")
                      : t("compare.folded", { count: item.count })}
                  </Button>
                </td>
              </tr>
            ) : (
              <CompareRow
                key={item.row.after?.id ?? item.row.before?.id ?? item.index}
                row={item.row}
                onRestoreBlock={onRestoreBlock}
                busy={busy}
              />
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}

function CompareRow({
  row,
  onRestoreBlock,
  busy,
}: {
  row: Row;
  onRestoreBlock?: (blockId: string) => void;
  busy?: boolean;
}) {
  const { t } = useI18n();
  const { before, after } = row;
  const pieces =
    before && after && before.text !== after.text ? diffWords(before.text, after.text) : null;
  // Bringing back makes sense where the left block is missing or different on the right.
  const restorable =
    onRestoreBlock && before && (!after || before.signature !== after.signature) ? before : null;
  const status = {
    same: null,
    changed: t("compare.statusChanged"),
    removed: t("compare.statusRemoved"),
    added: t("compare.statusAdded"),
    moved: t("compare.statusMoved"),
  }[row.status];
  return (
    <tr data-status={row.status}>
      <td className={classes.cell} data-side="before">
        {before && (
          <BlockCell block={before} pieces={pieces?.before}>
            {row.status === "removed" && <span className={classes.status}>{status}</span>}
            {restorable && (
              <Button
                size="compact-xs"
                variant="light"
                leftSection={<Undo2 size={12} />}
                title={t("compare.restoreBlockHint")}
                disabled={busy}
                onClick={() => onRestoreBlock?.(restorable.id)}
              >
                {t("compare.restoreBlock")}
              </Button>
            )}
          </BlockCell>
        )}
      </td>
      <td className={classes.cell} data-side="after">
        {after && (
          <BlockCell block={after} pieces={pieces?.after}>
            {row.status !== "removed" && status && <span className={classes.status}>{status}</span>}
          </BlockCell>
        )}
      </td>
    </tr>
  );
}

function BlockCell({
  block,
  pieces,
  children,
}: {
  block: Block;
  pieces?: Piece[];
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const type = blockType(block, t);
  const indent = { "--depth": block.depth } as CSSProperties;
  return (
    <div className={classes.block} style={indent}>
      <div className={classes.head}>
        <span className={classes.type}>{type}</span>
        {children}
      </div>
      <div className={classes.text}>
        {pieces ? (
          pieces.map((piece, index) =>
            piece.kind === "removed" ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: pieces never reorder
              <del key={index}>{piece.text}</del>
            ) : piece.kind === "added" ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: pieces never reorder
              <ins key={index}>{piece.text}</ins>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: pieces never reorder
              <span key={index}>{piece.text}</span>
            ),
          )
        ) : block.text ? (
          block.text
        ) : block.type === "divider" ? null : (
          <span className={classes.empty}>{t("compare.empty")}</span>
        )}
      </div>
    </div>
  );
}

function blockType(block: Block, t: ReturnType<typeof useI18n>["t"]): string {
  switch (block.type) {
    case "heading":
      return t("compare.type.heading", { level: block.props.level ?? "1" });
    case "checkListItem":
      return block.props.checked === "true"
        ? t("compare.type.checkListItemDone")
        : t("compare.type.checkListItemOpen");
    case "callout": {
      const kind = block.props.kind;
      return t("compare.type.callout", {
        kind: t(`callout.kind.${isCalloutKind(kind) ? kind : "note"}`),
      });
    }
    case "paragraph":
    case "bulletListItem":
    case "numberedListItem":
    case "toggleListItem":
    case "quote":
    case "codeBlock":
    case "table":
    case "divider":
    case "image":
    case "math":
      return t(`compare.type.${block.type}`);
    default:
      return t("compare.type.other", { type: block.type });
  }
}
