// The tag overview (NAV-22, D-144): every tag with the number of its pages; for the chosen one its
// pages, newest change first, and what one does with the tag itself – rename (works on every page at
// once), color, delete. Deleting asks first and only leaves a note: the pages stay as they are, and
// the tag comes back with its assignments from the list of deleted tags.
import { ActionIcon, Button, Group, Menu, Modal, Stack, Text, TextInput } from "@mantine/core";
import { RotateCcw, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { EmptyState } from "../../ui/EmptyState";
import { wantsNewTab } from "../../ui/shortcuts";
import { PageIcon } from "../workspace/PageIcon";
import {
  deleteTag,
  renameTag,
  restoreTag,
  setTagColor,
  TAG_COLORS,
  TAG_NAME_MAX,
  type TagDef,
  tagCounts,
} from "../workspace/tags";
import type { PageRecord } from "../workspace/tree";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { showTag, useShownTag } from "./shownTag";
import { TagChip } from "./TagChip";
import classes from "./tags.module.css";

function TagActions({ tag, count }: { tag: TagDef; count: number }) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  return (
    <Group gap="xs" wrap="nowrap" align="flex-start">
      <TextInput
        style={{ flex: 1 }}
        aria-label={t("tags.rename", { name: tag.name })}
        defaultValue={tag.name}
        key={`${tag.id}-${tag.name}`}
        maxLength={TAG_NAME_MAX}
        error={problem}
        onChange={() => setProblem(null)}
        onBlur={(event) => {
          const input = event.currentTarget;
          const result = workspace.changeTags((doc) => renameTag(doc, tag.id, input.value));
          if (result === "taken") setProblem(t("tags.taken"));
          if (result === "empty") input.value = tag.name;
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <ActionIcon
            variant="default"
            size="lg"
            aria-label={t("tags.colorOf", { name: tag.name })}
          >
            <span
              className={classes.swatch}
              style={{ background: `var(--bw-option-${tag.color})` }}
            />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <div className={classes.swatches}>
            {TAG_COLORS.map((color) => (
              <Menu.Item
                key={color}
                aria-label={t(`collection.color.${color}`)}
                aria-checked={color === tag.color}
                role="menuitemradio"
                onClick={() => workspace.changeTags((doc) => setTagColor(doc, tag.id, color))}
              >
                <span
                  className={classes.swatch}
                  style={{ background: `var(--bw-option-${color})` }}
                />
              </Menu.Item>
            ))}
          </div>
        </Menu.Dropdown>
      </Menu>
      <ActionIcon
        variant="subtle"
        color="gray"
        size="lg"
        aria-label={t("tags.delete", { name: tag.name })}
        onClick={() => setConfirming(true)}
      >
        <Trash2 size={16} />
      </ActionIcon>
      <Modal
        opened={confirming}
        onClose={() => setConfirming(false)}
        title={t("tags.deleteTitle", { name: tag.name })}
      >
        <Stack gap="md">
          <Text size="sm">{t("tags.deleteText", { count })}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirming(false)}>
              {t("tags.cancel")}
            </Button>
            <Button
              color="red"
              onClick={() => {
                workspace.changeTags((doc) => deleteTag(doc, tag.id, Date.now()));
                setConfirming(false);
                showTag(null);
              }}
            >
              {t("tags.deleteConfirm")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Group>
  );
}

export function TagsView({ active }: { active: boolean }) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const shown = useShownTag();
  const [restoreProblem, setRestoreProblem] = useState<string | null>(null);
  // Pages in the trash or the archive (NAV-27) are not counted or listed.
  const { tagDefs, deletedTagDefs, pageTags, treeIds, pages } = workspace;
  const counts = useMemo(() => tagCounts(pageTags, treeIds), [pageTags, treeIds]);
  const chosen = tagDefs.find((def) => def.id === shown) ?? tagDefs[0] ?? null;
  const tagged = useMemo(() => {
    if (!chosen) return [];
    const found: PageRecord[] = [];
    for (const [pageId, ids] of pageTags) {
      const page = pages.get(pageId);
      if (page && treeIds.has(pageId) && ids.includes(chosen.id)) found.push(page);
    }
    return found.sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1));
  }, [chosen, pageTags, pages, treeIds]);

  /** The pages above a page, as a quiet note beside its title. */
  const pathOf = (page: PageRecord): string => {
    const titles: string[] = [];
    const seen = new Set<string>();
    for (let id = page.parentId; id !== null && !seen.has(id); ) {
      seen.add(id);
      const parent = pages.get(id);
      if (!parent) break;
      titles.unshift(parent.title || t("sidebar.untitled"));
      id = parent.parentId;
    }
    return titles.join(" › ");
  };

  if (!active) return null;
  return (
    <section className={classes.view} aria-label={t("tags.title")}>
      <header>
        <h1 className={classes.title}>{t("tags.title")}</h1>
        <p className={classes.hint}>{t("tags.hint")}</p>
      </header>
      {tagDefs.length === 0 ? (
        <EmptyState>{t("tags.none")}</EmptyState>
      ) : (
        <ul className={classes.cloud} aria-label={t("tags.all")}>
          {tagDefs.map((def) => (
            <li key={def.id}>
              <TagChip
                tag={def}
                count={counts.get(def.id) ?? 0}
                pressed={def.id === chosen?.id}
                onOpen={() => showTag(def.id)}
              />
            </li>
          ))}
        </ul>
      )}
      {chosen && (
        <section className={classes.section} aria-label={chosen.name}>
          <TagActions tag={chosen} count={counts.get(chosen.id) ?? 0} />
          {tagged.length === 0 ? (
            <p className={classes.hint}>{t("tags.noPages")}</p>
          ) : (
            <div className={classes.pages}>
              {tagged.map((page) => {
                const path = pathOf(page);
                return (
                  <button
                    key={page.id}
                    type="button"
                    className={classes.pageRow}
                    onClick={(event) =>
                      wantsNewTab(event)
                        ? workspace.openInNewTab(page.id)
                        : workspace.select(page.id)
                    }
                    onAuxClick={(event) => {
                      if (event.button === 1) workspace.openInNewTab(page.id);
                    }}
                  >
                    <PageIcon kind={page.kind} />
                    <span className={classes.pageTitle}>
                      {page.title || t("editor.titlePlaceholder")}
                    </span>
                    {path && <span className={classes.pagePath}>{path}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}
      {deletedTagDefs.length > 0 && (
        <section className={classes.section} aria-label={t("tags.deleted")}>
          <h2 className={classes.sectionHeading}>{t("tags.deleted")}</h2>
          <p className={classes.hint}>{t("tags.deletedHint")}</p>
          {restoreProblem && (
            <Text size="sm" c="var(--bw-danger)" role="alert">
              {restoreProblem}
            </Text>
          )}
          <ul className={classes.cloud}>
            {deletedTagDefs.map((def) => (
              <li key={def.id}>
                <Group gap={4} wrap="nowrap">
                  <TagChip tag={def} />
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size="sm"
                    aria-label={t("tags.restore", { name: def.name })}
                    onClick={() => {
                      const result = workspace.changeTags((doc) => restoreTag(doc, def.id));
                      setRestoreProblem(
                        result === "taken" ? t("tags.restoreTaken", { name: def.name }) : null,
                      );
                    }}
                  >
                    <RotateCcw size={14} />
                  </ActionIcon>
                </Group>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
