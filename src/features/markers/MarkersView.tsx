// The marker overview (M14-7, NAV-21): every marked paragraph and every check list item on all
// pages, grouped by marker, page or the day the page was edited. Tasks are ticked off here (the
// change goes into the page), a click on the text jumps to the paragraph. Read from the core's
// projection (DS-09), asked again whenever the view is shown and after each change.
import { Checkbox, Group, SegmentedControl, Switch, Text, UnstyledButton } from "@mantine/core";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  CHECKLIST,
  LINK_MARK,
  type MarkerOverview,
  type MarkerPlace,
  markerPlaces,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { EmptyState } from "../../ui/EmptyState";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { MarkerIcon } from "./MarkerIcon";
import type { MarkerDef } from "./markers";
import classes from "./markersView.module.css";
import {
  GROUP_BY,
  type GroupBy,
  groupPlaces,
  type Group as PlaceGroup,
  type Row,
} from "./overviewModel";
import { setPlaceDone } from "./tickOff";

const GROUP_KEY = "ui.markers.groupBy";
const DONE_KEY = "ui.markers.showDone";

function stored(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function store(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // A view setting of this device; without storage it is simply not remembered.
  }
}

export function MarkersView({ active }: { active: boolean }) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const [overview, setOverview] = useState<MarkerOverview | null>(null);
  const [asked, setAsked] = useState(0);
  const [failed, setFailed] = useState(false);
  const [by, setBy] = useState<GroupBy>(() => {
    const value = stored(GROUP_KEY);
    return GROUP_BY.includes(value as GroupBy) ? (value as GroupBy) : "marker";
  });
  const [showDone, setShowDone] = useState(() => stored(DONE_KEY) === "true");

  // Paragraphs of pages in the archive stay out, as in the search (NAV-27). A key, so that only a
  // change of the archive asks again, not every change of the tree.
  const archivedKey = [...workspace.archiveOwners.keys()].join("\u0000");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `asked` is the moment to ask again.
  useEffect(() => {
    if (!active) return;
    let live = true;
    const leftOut = archivedKey ? archivedKey.split("\u0000") : [];
    markerPlaces(undefined, leftOut.length > 0 ? { exceptPages: leftOut } : undefined).then(
      (result) => {
        if (!live) return;
        setOverview(result);
        setFailed(false);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [active, asked, archivedKey]);

  const defs = workspace.markerDefs;
  const defOf = useMemo(() => new Map(defs.map((def) => [def.id, def])), [defs]);
  const groups = useMemo(
    () =>
      groupPlaces(
        overview?.places ?? [],
        by,
        defs.map((def) => def.id),
        showDone,
        new Date(),
      ),
    [overview, by, defs, showDone],
  );

  const titleOf = (id: string) => workspace.pages.get(id)?.title || t("editor.titlePlaceholder");
  const nameOf = (markerId: string) =>
    markerId === CHECKLIST ? t("markers.overview.tasks") : (defOf.get(markerId)?.name ?? "");
  const open = (row: Row) => {
    workspace.select(row.pageId);
    workspace.requestEditorFocus(row.pageId, { blockId: row.blockId });
  };
  const tick = (row: Row, markerId: string, done: boolean) => {
    // Shown at once; the list from the core follows a moment later.
    setOverview(
      (current) =>
        current && {
          ...current,
          places: current.places.map((place) =>
            place.pageId === row.pageId &&
            place.blockId === row.blockId &&
            place.markerId === markerId
              ? { ...place, doneAt: done ? Date.now() : null }
              : place,
          ),
        },
    );
    const place: MarkerPlace = {
      pageId: row.pageId,
      title: row.title,
      path: row.path,
      blockId: row.blockId,
      markerId,
      doneAt: null,
      context: row.context,
      editedAt: null,
    };
    setPlaceDone(place, done).then(
      () => setAsked((count) => count + 1),
      () => setFailed(true),
    );
  };

  /** The block's text with page links shown by their current titles. */
  const context = (text: string) => {
    if (!text) return t("markers.overview.empty");
    const parts: ReactNode[] = [];
    text.split(LINK_MARK).forEach((part, index) => {
      if (index % 2 === 0) {
        if (part) parts.push(part);
      } else {
        parts.push(
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text never move.
          <span key={index} className={classes.link}>
            {titleOf(part)}
          </span>,
        );
      }
    });
    return parts;
  };

  const label = (group: PlaceGroup): string => {
    if (group.kind === "marker") return nameOf(group.markerId);
    if (group.kind === "page") {
      return [...group.path, group.title || t("editor.titlePlaceholder")].join(" › ");
    }
    return t(`markers.overview.date.${group.bucket}`);
  };

  const heading = (group: PlaceGroup) => {
    if (group.kind === "marker") {
      const def = defOf.get(group.markerId);
      return (
        <>
          {group.markerId === CHECKLIST ? (
            <MarkerIcon symbol="check" checkable />
          ) : (
            def && <MarkerIcon symbol={def.symbol} checkable={def.checkable} />
          )}
          {nameOf(group.markerId)}
        </>
      );
    }
    return label(group);
  };

  const mark = (row: Row, markerId: string, doneAt: number | null, def: MarkerDef | undefined) => {
    const checkable = markerId === CHECKLIST || def?.checkable;
    const name = nameOf(markerId);
    if (checkable) {
      // A protected page keeps its ticks as they are (ED-40).
      const locked = workspace.pages.get(row.pageId)?.readOnly === true;
      return (
        <Checkbox
          key={markerId}
          size="xs"
          checked={doneAt !== null}
          disabled={locked}
          title={locked ? t("readOnly.blocked") : undefined}
          aria-label={t("markers.overview.tick", { name, text: row.context || name })}
          onChange={(event) => tick(row, markerId, event.currentTarget.checked)}
        />
      );
    }
    return (
      <span key={markerId} className={classes.mark} role="img" aria-label={name} title={name}>
        {def && <MarkerIcon symbol={def.symbol} />}
      </span>
    );
  };

  return (
    <section className={classes.view} aria-label={t("markers.overview.title")}>
      <header>
        <h1 className={classes.title}>{t("markers.overview.title")}</h1>
        <p className={classes.hint}>{t("markers.overview.hint")}</p>
      </header>
      <Group gap="md" wrap="wrap">
        <SegmentedControl
          size="xs"
          aria-label={t("markers.overview.groupBy")}
          value={by}
          onChange={(value) => {
            setBy(value as GroupBy);
            store(GROUP_KEY, value);
          }}
          data={GROUP_BY.map((value) => ({ value, label: t(`markers.overview.by.${value}`) }))}
        />
        <Switch
          size="xs"
          label={t("markers.overview.showDone")}
          checked={showDone}
          onChange={(event) => {
            const next = event.currentTarget.checked;
            setShowDone(next);
            store(DONE_KEY, String(next));
          }}
        />
      </Group>
      {failed && (
        <Text c="var(--bw-danger)" role="alert">
          {t("markers.overview.failed")}
        </Text>
      )}
      {overview && groups.length === 0 && <EmptyState>{t("markers.overview.none")}</EmptyState>}
      {groups.map((group) => (
        <section key={group.key} className={classes.group} aria-label={label(group)}>
          <h2 className={classes.groupHeading}>
            {heading(group)}
            <span className={classes.count}>{group.rows.length}</span>
          </h2>
          {group.rows.map((row) => {
            const allDone = row.markers.every((one) => one.doneAt !== null);
            return (
              <div key={row.key} className={classes.row} data-done={allDone || undefined}>
                <span className={classes.marks}>
                  {row.markers.map((one) =>
                    mark(row, one.markerId, one.doneAt, defOf.get(one.markerId)),
                  )}
                </span>
                <UnstyledButton className={classes.jump} onClick={() => open(row)}>
                  <span className={classes.context}>{context(row.context)}</span>
                  {group.kind !== "page" && (
                    <span className={classes.where}>
                      {[...row.path, row.title || t("editor.titlePlaceholder")].join(" › ")}
                    </span>
                  )}
                </UnstyledButton>
              </div>
            );
          })}
        </section>
      ))}
      {overview?.truncated && <p className={classes.hint}>{t("markers.overview.truncated")}</p>}
    </section>
  );
}
