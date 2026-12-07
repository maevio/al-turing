// The path of what is open, in the bar above it (D-127): for a page the pages above it, each a step
// back up; for a view of the app its name. It answers "where am I" without a look at the sidebar.
import { ChevronRight } from "lucide-react";
import type { PageRecord } from "../features/workspace/tree";
import { useWorkspace } from "../features/workspace/WorkspaceProvider";
import { useI18n } from "../i18n/I18nProvider";
import classes from "./Layout.module.css";
import { useViewName } from "./useViewName";

/** The pages above a page, top down; a broken chain (a move under way) simply ends. */
function ancestorsOf(pages: Map<string, PageRecord>, id: string | null): PageRecord[] {
  const above: PageRecord[] = [];
  const seen = new Set<string>();
  let parentId = id ? (pages.get(id)?.parentId ?? null) : null;
  while (parentId !== null && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = pages.get(parentId);
    if (!parent) break;
    above.unshift(parent);
    parentId = parent.parentId;
  }
  return above;
}

export function Breadcrumb() {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const id = workspace.selectedId;
  const name = useViewName([id]);
  const above = ancestorsOf(workspace.pages, id);
  return (
    <nav aria-label={t("path.label")} className={classes.path}>
      <ol className={classes.pathList}>
        {above.map((page) => (
          <li key={page.id} className={classes.pathStep}>
            <button
              type="button"
              className={classes.pathLink}
              onClick={() => workspace.select(page.id)}
            >
              {page.title || t("sidebar.untitled")}
            </button>
            <ChevronRight size={12} aria-hidden className={classes.pathSeparator} />
          </li>
        ))}
        <li className={classes.pathCurrent} aria-current="page">
          {name(id)}
        </li>
      </ol>
    </nav>
  );
}
