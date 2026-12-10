// A record as a page (DB-32): its title, its values and its blocks. The same in the peek beside the
// view and as a full page. Title and values are written by the core (D-69), the blocks by the editor
// like on any page; each has its own history (BH-UR-03). A record template (D-109) opens the same way,
// with a band that says edits only reach new records.
import { ActionIcon, Button, Group, Stack, Text, Tooltip } from "@mantine/core";
import { ChevronLeft, CopyPlus, LayoutTemplate, Link2, Maximize2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type CellValue,
  type RecordRow,
  recordInfo,
  setRecordCover,
  setRecordTitle,
  setRecordValue,
  trashRecords,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { showNotice } from "../../ui/notice";
import { historyAction } from "../editor/historyKeys";
import { useCover } from "../editor/PageCover";
import { PageBody } from "../editor/PageView";
import { copyLinkTo } from "../links/copyLink";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { ActionHistory, historyOf } from "./actionHistory";
import classes from "./collections.module.css";
import { madeWithUndo, recordFromTemplate, saveRecordAsTemplate } from "./recordTemplates";
import { properties, RELATION } from "./schema";
import { useDocument } from "./useDocument";
import { useRecordChange } from "./useRecordChange";
import { TextField, ValueCell } from "./ValueCell";

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

interface Props {
  recordId: string;
  active: boolean;
  /** In the peek beside a view; otherwise a page of its own. */
  peek?: boolean;
  /** A record just made from a view: its title is where typing goes. */
  focusTitle?: boolean;
  /** Something the view behind it shows has changed. */
  onChanged?: () => void;
  /** Opens another record in its place (one made from this template); by default as a page. */
  onOpenRecord?: (recordId: string) => void;
  /** The peek closes: the record went to the trash, or opens as a full page. */
  onLeave?: () => void;
}

function RecordValues({
  record,
  onSave,
}: {
  record: RecordRow;
  onSave: (propertyId: string, value: CellValue | null) => Promise<void>;
}) {
  const { t } = useI18n();
  const loaded = useDocument(record.collectionId);
  const doc = loaded.kind === "ready" ? loaded.doc : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `loaded` changes with every update.
  const columns = useMemo(
    () =>
      (doc ? properties(doc) : []).filter(
        // Nothing links to a template: the reverse side of a relation has nothing to show there.
        (column) => !(record.template && column.type === RELATION && column.config.reverseOf),
      ),
    [doc, loaded, record.template],
  );
  if (!doc || columns.length === 0) return null;
  const shownTitle = record.title || t("editor.titlePlaceholder");
  return (
    <dl className={classes.recordValues} aria-label={t("collection.recordValues")}>
      {columns.map((column) => {
        const names = { property: column.name, record: shownTitle };
        return (
          <div key={column.id} className={classes.recordValue}>
            <dt className={classes.recordValueName}>{column.name}</dt>
            <dd className={classes.recordValueCell}>
              <ValueCell
                doc={doc}
                property={column}
                value={record.values[column.id]}
                links={record.links?.[column.id]}
                label={t("collection.cell", names)}
                endLabel={t("collection.dateEnd", names)}
                rich
                onSave={(value) => onSave(column.id, value)}
              />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function RecordPage({
  recordId,
  active,
  peek = false,
  focusTitle = false,
  onChanged,
  onOpenRecord,
  onLeave,
}: Props) {
  const { t, language } = useI18n();
  const workspace = useWorkspace();
  const [record, setRecord] = useState<RecordRow | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const showError = useCallback(
    (failure: unknown) => setError(t("collection.error", { message: messageOf(failure) })),
    [t],
  );
  const history = useMemo(() => new ActionHistory(), []);
  const head = useRef<HTMLDivElement>(null);
  const changed = useRef(onChanged);
  changed.current = onChanged;

  const reload = useCallback(async () => {
    setRecord(await recordInfo(recordId));
    changed.current?.();
  }, [recordId]);

  // Also when coming back to it: the title or values may have changed in the view.
  useEffect(() => {
    if (!active) return;
    let current = true;
    recordInfo(recordId).then(
      (found) => {
        if (current) setRecord(found);
      },
      (failure: unknown) => {
        if (current) showError(failure);
      },
    );
    return () => {
      current = false;
    };
  }, [recordId, active, showError]);

  const clearError = useCallback(() => setError(null), []);
  const change = useRecordChange(history, reload, showError, clearError);
  // Written by the core into the record (ED-35); undo goes through the record's own history.
  const cover = useCover({
    cover: record?.cover ?? null,
    save: (next) => {
      void change(
        () => setRecordCover(recordId, next),
        (previous) => ({
          undo: () => setRecordCover(recordId, previous),
          redo: () => setRecordCover(recordId, next),
        }),
      );
    },
    onHistory: (action) => {
      history[action]().catch(showError);
    },
    inset: peek,
  });

  // The title and the values have their own history; undo in the blocks belongs to the editor.
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const action = historyAction(event);
      if (!action || event.defaultPrevented) return;
      if (!head.current?.contains(event.target as Node)) return;
      event.preventDefault();
      history[action]().catch(showError);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active, history, showError]);

  if (record === undefined) {
    return error ? (
      <Text role="alert" size="sm" c="var(--bw-danger)">
        {error}
      </Text>
    ) : null;
  }
  if (record === null || record.trashedAt !== null) {
    return <Text className={classes.muted}>{t("collection.recordGone")}</Text>;
  }

  const onTitle = (title: string) =>
    change(
      () => setRecordTitle(recordId, title),
      (previous) => ({
        undo: () => setRecordTitle(recordId, previous),
        redo: () => setRecordTitle(recordId, title),
      }),
    );
  const onValue = (propertyId: string, value: CellValue | null) =>
    change(
      () => setRecordValue(recordId, propertyId, value),
      (previous) => ({
        undo: () => setRecordValue(recordId, propertyId, previous),
        redo: () => setRecordValue(recordId, propertyId, value),
      }),
    );
  const collection = workspace.pages.get(record.collectionId);
  const shownTitle = record.title || t("editor.titlePlaceholder");

  const recordFromThis = () => {
    const make = () => recordFromTemplate(record, new Date(), language);
    void madeWithUndo(historyOf(record.collectionId), make).then((made) => {
      changed.current?.();
      if (!made) return;
      if (onOpenRecord) onOpenRecord(made.id);
      else workspace.select(made.id);
    }, showError);
  };
  const saveAsTemplate = () => {
    const save = () => saveRecordAsTemplate(record);
    void madeWithUndo(historyOf(record.collectionId), save).then(
      () => showNotice(t("recordTemplates.saved", { name: shownTitle })),
      showError,
    );
  };

  return (
    <PageBody
      pageId={recordId}
      active={active}
      cover={cover.band}
      header={(versions) => (
        <Stack gap="xs" ref={head} role="region" aria-label={t("collection.recordLabel")}>
          <Group gap="xs" justify="space-between" wrap="nowrap">
            {!peek && collection ? (
              <Button
                size="compact-xs"
                variant="subtle"
                leftSection={<ChevronLeft size={14} />}
                onClick={() => workspace.select(record.collectionId)}
              >
                {t("collection.backToCollection", {
                  name: collection.title || t("editor.titlePlaceholder"),
                })}
              </Button>
            ) : (
              <span />
            )}
            <Group gap={4} wrap="nowrap">
              {peek && (
                <Tooltip label={t("collection.openFull")}>
                  <ActionIcon
                    variant="subtle"
                    aria-label={t("collection.openFull")}
                    onClick={() => {
                      onLeave?.();
                      workspace.select(recordId);
                    }}
                  >
                    <Maximize2 size={16} />
                  </ActionIcon>
                </Tooltip>
              )}
              {versions}
              {cover.add}
              {!record.template && (
                <Tooltip label={t("recordTemplates.saveAs")}>
                  <ActionIcon
                    variant="subtle"
                    aria-label={t("recordTemplates.saveAs")}
                    onClick={saveAsTemplate}
                  >
                    <LayoutTemplate size={16} />
                  </ActionIcon>
                </Tooltip>
              )}
              <Tooltip label={t("links.copy")}>
                <ActionIcon
                  variant="subtle"
                  aria-label={t("links.copy")}
                  onClick={() => copyLinkTo(recordId, null, t)}
                >
                  <Link2 size={16} />
                </ActionIcon>
              </Tooltip>
              <Tooltip label={t("collection.trashRecord", { title: shownTitle })}>
                <ActionIcon
                  variant="subtle"
                  aria-label={t("collection.trashRecord", { title: shownTitle })}
                  onClick={() => {
                    // In the collection's history: undo there brings the record back (BH-UR-01).
                    const trash = historyOf(record.collectionId).perform(
                      () => trashRecords([recordId], true),
                      () => ({
                        undo: () => trashRecords([recordId], false),
                        redo: () => trashRecords([recordId], true),
                      }),
                    );
                    void trash.then(() => {
                      changed.current?.();
                      onLeave?.();
                      if (!peek) {
                        workspace.closeRecord(recordId);
                        workspace.select(record.collectionId);
                      }
                    }, showError);
                  }}
                >
                  <Trash2 size={16} />
                </ActionIcon>
              </Tooltip>
            </Group>
          </Group>
          {record.template && (
            <div className={classes.templateBar}>
              <LayoutTemplate size={16} aria-hidden className={classes.templateBarIcon} />
              <span className={classes.templateBarText}>{t("recordTemplates.barText")}</span>
              <Button
                variant="default"
                size="xs"
                leftSection={<CopyPlus size={14} />}
                onClick={recordFromThis}
              >
                {t("recordTemplates.use")}
              </Button>
            </div>
          )}
          <div className={classes.recordTitle}>
            <TextField
              label={t("collection.recordTitle")}
              placeholder={t("editor.titlePlaceholder")}
              value={record.title}
              autoFocus={focusTitle}
              onCommit={onTitle}
            />
          </div>
          <RecordValues record={record} onSave={onValue} />
          {error && (
            <Text role="alert" size="sm" c="var(--bw-danger)">
              {error}
            </Text>
          )}
        </Stack>
      )}
    />
  );
}
