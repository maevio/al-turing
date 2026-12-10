// The gallery of a collection (DB-22): a card per record with its cover or the first image of its
// content, its title and a few values. A click on a card opens the record beside the view, and so does a new
// record. The cards come in pages; "show more" adds the next ones, so a large collection stays light.
import { ActionIcon, Button, Group, Stack, Text } from "@mantine/core";
import { FileText, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type * as Y from "yjs";
import { type RecordRow, trashRecords, type ViewQuery } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { useWeekStart } from "../../ui/weekStart";
import { attachmentUrl } from "../editor/attachments";
import { usePictureUrl } from "../editor/usePictureUrl";
import type { ActionHistory } from "./actionHistory";
import { CardValue, cardValueOf } from "./CardValue";
import classes from "./collections.module.css";
import { makeRecord } from "./recordTemplates";
import type { Property } from "./schema";
import { syncSchema } from "./typeChange";
import { useRecordChange } from "./useRecordChange";
import { useViewPages } from "./useViewPages";
import { type ViewState, visibleFields } from "./view";
import { fieldInUse } from "./viewFilters";
import { emptyViewText, viewQueryFilters } from "./viewSearch";

/** How many cards the gallery shows at first, and how many more each time. */
const GALLERY_PAGE = 60;
const CARD_VALUES = 3;
// The core reads the content of a record about a second after the last change, two at the latest:
// a new picture arrives a little after the title and the values.
const PICTURE_DELAY_MS = 2500;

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

interface CardProps {
  row: RecordRow;
  properties: Property[];
  showPicture: boolean;
  onOpen: (row: RecordRow) => void;
  onTrash: (row: RecordRow) => void;
}

function GalleryCard({ row, properties, showPicture, onOpen, onTrash }: CardProps) {
  const { t } = useI18n();
  const title = row.title || t("editor.titlePlaceholder");
  const picture = usePictureUrl(showPicture && row.preview ? attachmentUrl(row.preview) : null);
  // A cover shows the same part as at the head of the record.
  const coverY =
    row.cover && row.preview && row.cover.url === attachmentUrl(row.preview) ? row.cover.y : null;
  // A picture that cannot be shown (its attachment is gone) leaves the calm surface.
  const [failed, setFailed] = useState<string | null>(null);
  const shown = properties
    .flatMap((property) => {
      const value = cardValueOf(row, property);
      return value ? [{ property, value }] : [];
    })
    .slice(0, CARD_VALUES);
  return (
    <li className={classes.galleryCard}>
      {showPicture && (
        <div className={classes.galleryPicture} aria-hidden>
          {picture && picture !== failed ? (
            <img
              src={picture}
              alt=""
              loading="lazy"
              style={coverY === null ? undefined : { objectPosition: `50% ${coverY}%` }}
              onError={() => setFailed(picture)}
            />
          ) : (
            <FileText size={22} />
          )}
        </div>
      )}
      <div className={classes.galleryBody}>
        {/* The whole card opens the record (see the CSS); the button names it. */}
        <button
          type="button"
          className={classes.galleryOpen}
          aria-label={t("collection.openRecord", { title })}
          onClick={() => onOpen(row)}
        >
          {title}
        </button>
        {shown.map(({ property, value }) => (
          <div key={property.id} className={classes.cardValue}>
            <Text size="xs" className={classes.muted} span>
              {property.name}
            </Text>
            <CardValue property={property} value={value} links={row.links?.[property.id]} />
          </div>
        ))}
      </div>
      <ActionIcon
        className={classes.galleryTrash}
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

export function GalleryView({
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
  const [limit, setLimit] = useState(GALLERY_PAGE);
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
  const { total, rowAt, ensure, refresh } = useViewPages(collectionId, query, showError);
  const shown = Math.min(limit, total ?? 0);
  useEffect(() => {
    if (shown > 0) ensure(0, shown - 1, null);
  }, [shown, ensure]);

  useEffect(() => {
    if (changes === 0) return;
    refresh().catch(showError);
    const later = setTimeout(() => refresh().catch(showError), PICTURE_DELAY_MS);
    return () => clearTimeout(later);
  }, [changes, refresh, showError]);
  // Values are converted by the saved schema (see the table).
  const schemaKey = columns.map((column) => `${column.id}:${column.type}`).join();
  useEffect(() => {
    if (!schemaKey) return;
    syncSchema(collectionId).then(refresh).catch(showError);
  }, [schemaKey, collectionId, refresh, showError]);
  const clearError = useCallback(() => setError(null), []);
  const change = useRecordChange(history, refresh, showError, clearError);

  const properties = visibleFields(view, columns).flatMap((field) => {
    const property = columns.find((candidate) => candidate.id === field);
    return property ? [property] : [];
  });
  const onTrash = (row: RecordRow) =>
    void change(
      () => trashRecords([row.id], true),
      () => ({
        undo: () => trashRecords([row.id], false),
        redo: () => trashRecords([row.id], true),
      }),
    );
  const newRecord = () => {
    let created: string | null = null;
    void change(
      async () => {
        created = (await makeRecord(collectionId, doc, language))?.id ?? null;
      },
      () => {
        const ids = created ? [created] : [];
        return {
          undo: () => trashRecords(ids, true),
          redo: () => trashRecords(ids, false),
        };
      },
    ).then(() => {
      if (created) onOpen(created, true);
    });
  };

  const count = new Intl.NumberFormat(language);
  return (
    <Stack gap="xs">
      {total === 0 ? (
        <Text className={classes.muted}>{t(emptyViewText(search, filters))}</Text>
      ) : (
        <ul
          className={classes.gallery}
          data-size={view.cardSize}
          aria-label={t("collection.records")}
        >
          {Array.from({ length: shown }, (_, index) => {
            const row = rowAt(index);
            return row ? (
              <GalleryCard
                key={row.id}
                row={row}
                properties={properties}
                showPicture={view.cardPicture}
                onOpen={(card) => onOpen(card.id)}
                onTrash={onTrash}
              />
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: a place still loading has nothing else.
              <li key={`loading/${index}`} className={classes.galleryCard} aria-busy />
            );
          })}
        </ul>
      )}
      <Group gap="xs">
        {total !== null && total > shown && (
          <Button
            size="compact-sm"
            variant="subtle"
            onClick={() => setLimit((current) => current + GALLERY_PAGE)}
          >
            {t("collection.gallery.more", {
              shown: count.format(shown),
              count: count.format(total),
            })}
          </Button>
        )}
        <Button
          size="compact-sm"
          variant="subtle"
          leftSection={<Plus size={14} />}
          onClick={newRecord}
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
