// Back/forward through opened pages (NAV-08) with the platform's shortcuts (KB-23):
// Cmd+[ / Cmd+] on macOS, Alt+Left / Alt+Right elsewhere (on macOS Alt+arrows move by word).
import { ActionIcon, Group, Tooltip } from "@mantine/core";
import { useHotkeys } from "@mantine/hooks";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useWorkspace } from "../features/workspace/WorkspaceProvider";
import { useI18n } from "../i18n/I18nProvider";
import { hotkeys, mainShortcut } from "../ui/shortcutCatalog";
import { useShortcutText } from "../ui/useShortcutText";

export function HistoryButtons() {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const keyText = useShortcutText();
  // Works everywhere, also while typing in the editor (like KB-01).
  useHotkeys(
    [...hotkeys("back", () => workspace.back()), ...hotkeys("forward", () => workspace.forward())],
    [],
    true,
  );
  return (
    <Group gap={0} wrap="nowrap" style={{ flex: "none" }} role="group" aria-label={t("nav.label")}>
      <Tooltip label={`${t("nav.back")} (${keyText(mainShortcut("back"))})`}>
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label={t("nav.back")}
          disabled={!workspace.canGoBack}
          onClick={workspace.back}
        >
          <ArrowLeft size={16} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label={`${t("nav.forward")} (${keyText(mainShortcut("forward"))})`}>
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label={t("nav.forward")}
          disabled={!workspace.canGoForward}
          onClick={workspace.forward}
        >
          <ArrowRight size={16} />
        </ActionIcon>
      </Tooltip>
    </Group>
  );
}
