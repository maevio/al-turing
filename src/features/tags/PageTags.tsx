// The tags of a page below its title (NAV-22, D-144). Shown only when the page has some, so a page
// without tags keeps its calm head; the first tag comes through the tag button above the page.
import { useI18n } from "../../i18n/I18nProvider";
import { untagPage } from "../workspace/tags";
import { TAGS_VIEW } from "../workspace/views";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { showTag } from "./shownTag";
import { TagChip } from "./TagChip";
import { TagPicker } from "./TagPicker";
import classes from "./tags.module.css";

export function PageTags({ pageId }: { pageId: string }) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const page = workspace.pages.get(pageId);
  const ids = workspace.pageTags.get(pageId);
  if (!page || page.template || !ids || ids.length === 0) return null;
  const byId = new Map(workspace.tagDefs.map((def) => [def.id, def]));
  return (
    <ul className={classes.row} aria-label={t("tags.ofPage")}>
      {ids.flatMap((id) => {
        const tag = byId.get(id);
        if (!tag) return [];
        return [
          <li key={id}>
            <TagChip
              tag={tag}
              onOpen={() => {
                showTag(id);
                workspace.select(TAGS_VIEW);
              }}
              onRemove={() => workspace.changeTags((doc) => untagPage(doc, pageId, id))}
            />
          </li>,
        ];
      })}
      <li>
        <TagPicker pageId={pageId} trigger="row" />
      </li>
    </ul>
  );
}
