// Favorites above the page tree (NAV-06): pinned pages in an order of their own. A click opens the
// page; drag a row onto another, or press Alt+arrow up/down, to reorder.
import { type DragEvent, type KeyboardEvent, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { wantsNewTab } from "../../ui/shortcuts";
import { treeRowHeightPx } from "../../ui/tokens";
import { PageIcon } from "../workspace/PageIcon";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import classes from "./Sidebar.module.css";

/** Its own drag type: the page tree does not take a favorite, and the other way round. */
const DRAG_TYPE = "application/x-notiz-favorite";

type Drop = { id: string; before: boolean };

export function Favorites() {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const { favorites } = workspace;
  const [dragged, setDragged] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  if (favorites.length === 0) return null;

  const dropOf = (event: DragEvent<HTMLElement>, id: string): Drop => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { id, before: event.clientY - bounds.top < bounds.height / 2 };
  };
  /** The favorite that the dragged one should stand before, for a drop on `target`. */
  const beforeId = (target: Drop) => {
    const at = favorites.findIndex((page) => page.id === target.id);
    return target.before ? target.id : (favorites[at + 1]?.id ?? null);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, index: number) => {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    const page = favorites[index];
    if (!page) return;
    event.preventDefault();
    if (event.key === "ArrowUp" && index > 0) {
      workspace.moveFavorite(page.id, favorites[index - 1]?.id ?? null);
    } else if (event.key === "ArrowDown" && index < favorites.length - 1) {
      workspace.moveFavorite(page.id, favorites[index + 2]?.id ?? null);
    }
  };

  return (
    <nav className={classes.favorites} aria-label={t("sidebar.favorites")}>
      <ul className={classes.favoriteList}>
        {favorites.map((page, index) => {
          const label = page.title || t("sidebar.untitled");
          const zone =
            drop?.id === page.id && dragged !== page.id
              ? drop.before
                ? classes.dropBefore
                : classes.dropAfter
              : "";
          return (
            <li key={page.id}>
              <button
                type="button"
                className={`${classes.row} ${zone}`}
                style={{ height: treeRowHeightPx }}
                aria-current={workspace.selectedId === page.id ? "page" : undefined}
                aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                draggable
                onClick={(event) =>
                  wantsNewTab(event) ? workspace.openInNewTab(page.id) : workspace.select(page.id)
                }
                onAuxClick={(event) => {
                  if (event.button === 1) workspace.openInNewTab(page.id);
                }}
                onKeyDown={(event) => onKeyDown(event, index)}
                onDragStart={(event) => {
                  event.dataTransfer.setData(DRAG_TYPE, page.id);
                  event.dataTransfer.effectAllowed = "move";
                  setDragged(page.id);
                }}
                onDragEnd={() => {
                  setDragged(null);
                  setDrop(null);
                }}
                onDragOver={(event) => {
                  if (!dragged || !event.dataTransfer.types.includes(DRAG_TYPE)) return;
                  event.preventDefault();
                  setDrop(dropOf(event, page.id));
                }}
                onDragLeave={() => setDrop(null)}
                onDrop={(event) => {
                  event.preventDefault();
                  const id = event.dataTransfer.getData(DRAG_TYPE) || dragged;
                  if (id && id !== page.id)
                    workspace.moveFavorite(id, beforeId(dropOf(event, page.id)));
                  setDragged(null);
                  setDrop(null);
                }}
              >
                <PageIcon kind={page.kind} />
                <span className={classes.favoriteTitle}>{label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
