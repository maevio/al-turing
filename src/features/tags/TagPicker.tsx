// Adding and taking off the tags of a page (NAV-22, D-144): a field with suggestions in a small
// popover, opened from the bar above the page or from the row of tags below its title. A name that
// exists (in any case) takes that tag, a new name makes a new one; the most used tags are suggested
// first. Every change is a step of its own to undo.
import { ActionIcon, Popover, TagsInput, Tooltip } from "@mantine/core";
import { Plus, Tag } from "lucide-react";
import { useMemo, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { TAG_NAME_MAX, tagCounts, tagNameKey, tagPageByName, untagPage } from "../workspace/tags";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { TagChip } from "./TagChip";

function TagField({ pageId }: { pageId: string }) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const { tagDefs, pageTags, treeIds } = workspace;
  const current = useMemo(() => {
    const byId = new Map(tagDefs.map((def) => [def.id, def]));
    return (pageTags.get(pageId) ?? []).flatMap((id) => byId.get(id) ?? []);
  }, [tagDefs, pageTags, pageId]);
  const suggestions = useMemo(() => {
    const counts = tagCounts(pageTags, treeIds);
    const shown = new Set(current.map((def) => tagNameKey(def.name)));
    // The definitions come sorted by name; a stable sort keeps that order among equal counts.
    return [...tagDefs]
      .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0))
      .flatMap((def) => {
        const key = tagNameKey(def.name);
        if (shown.has(key)) return [];
        shown.add(key);
        return [def.name];
      });
  }, [tagDefs, pageTags, treeIds, current]);
  const colorOf = new Map(current.map((def) => [def.name, def.color]));

  return (
    <TagsInput
      data-autofocus
      aria-label={t("tags.field")}
      placeholder={t("tags.placeholder")}
      value={current.map((def) => def.name)}
      data={suggestions}
      limit={8}
      maxLength={TAG_NAME_MAX}
      comboboxProps={{ withinPortal: false }}
      renderPill={({ value, onRemove }) =>
        value === undefined ? null : (
          <TagChip tag={{ name: value, color: colorOf.get(value) ?? "gray" }} onRemove={onRemove} />
        )
      }
      onChange={(names) =>
        workspace.changeTags((doc) =>
          doc.transact(() => {
            const now = Date.now();
            const wanted = new Set(names.map(tagNameKey));
            for (const tag of current) {
              if (!wanted.has(tagNameKey(tag.name))) untagPage(doc, pageId, tag.id);
            }
            for (const name of names) tagPageByName(doc, pageId, name, now);
          }),
        )
      }
    />
  );
}

export function TagPicker({ pageId, trigger }: { pageId: string; trigger: "bar" | "row" }) {
  const { t } = useI18n();
  const [opened, setOpened] = useState(false);
  const label = trigger === "bar" ? t("tags.edit") : t("tags.add");
  const button = (
    <ActionIcon
      variant="subtle"
      color="gray"
      size={trigger === "row" ? "sm" : undefined}
      c="var(--bw-text-muted)"
      aria-label={label}
      aria-expanded={opened}
      aria-haspopup="dialog"
      onClick={() => setOpened((open) => !open)}
    >
      {trigger === "bar" ? <Tag size={16} /> : <Plus size={14} />}
    </ActionIcon>
  );
  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      position="bottom-start"
      width={320}
      shadow="md"
      trapFocus
      returnFocus
    >
      <Popover.Target>
        {trigger === "bar" ? (
          <Tooltip label={label} disabled={opened}>
            {button}
          </Tooltip>
        ) : (
          button
        )}
      </Popover.Target>
      <Popover.Dropdown aria-label={t("tags.title")}>
        <TagField pageId={pageId} />
      </Popover.Dropdown>
    </Popover>
  );
}

/** The tag button in the bar above a page; records and templates are not in the tree and get none. */
export function TagButton({ pageId }: { pageId: string }) {
  const workspace = useWorkspace();
  const page = workspace.pages.get(pageId);
  if (!page || page.template) return null;
  return <TagPicker pageId={pageId} trigger="bar" />;
}
