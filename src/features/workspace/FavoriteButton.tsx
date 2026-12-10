// The star next to a page's title: pins the page to the favorites or unpins it (NAV-06).
import { ActionIcon, Tooltip } from "@mantine/core";
import { Star } from "lucide-react";
import { useI18n } from "../../i18n/I18nProvider";
import { useShortcutLabel } from "../../ui/useShortcutText";
import { useWorkspace } from "./WorkspaceProvider";

export function FavoriteButton({ pageId }: { pageId: string }) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const withKeys = useShortcutLabel();
  const pinned = typeof workspace.pages.get(pageId)?.favoriteKey === "string";
  // Records, templates and archived pages are not in the tree and cannot be pinned.
  if (!workspace.treeIds.has(pageId)) return null;
  const label = pinned ? t("sidebar.removeFavorite") : t("sidebar.addFavorite");
  return (
    <Tooltip label={withKeys(label, "favorite")}>
      <ActionIcon
        variant="subtle"
        color="gray"
        // A pinned page's star is in the signal color, the color for what is special (D-105).
        c={pinned ? "var(--bw-signal)" : "var(--bw-text-muted)"}
        aria-label={label}
        aria-pressed={pinned}
        onClick={() => workspace.setFavorite(pageId, !pinned)}
      >
        <Star size={16} fill={pinned ? "currentColor" : "none"} />
      </ActionIcon>
    </Tooltip>
  );
}
