// Back/forward through opened pages (NAV-08) with the platform's shortcuts (KB-23):
// Cmd+[ / Cmd+] on macOS, Alt+Left / Alt+Right elsewhere (on macOS Alt+arrows move by word), and
// with the side buttons of a mouse, as in a browser or the file manager (D-146).
import { ActionIcon, Group, Tooltip } from "@mantine/core";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useEffect } from "react";
import { useWorkspace } from "../features/workspace/WorkspaceProvider";
import { useI18n } from "../i18n/I18nProvider";
import { hotkeys } from "../ui/shortcutBindings";
import { useShortcutLabel } from "../ui/useShortcutText";
import { useWindowShortcuts } from "../ui/useWindowShortcuts";
import { mouseHistoryStep } from "./windowInput";

export function HistoryButtons() {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const withKeys = useShortcutLabel();
  // Works everywhere, also while typing in the editor (like KB-01).
  useWindowShortcuts([
    ...hotkeys("back", () => workspace.back()),
    ...hotkeys("forward", () => workspace.forward()),
  ]);
  // On the window: the webview would otherwise answer the side buttons with its own history.
  useEffect(() => {
    const hold = (event: MouseEvent) => {
      if (mouseHistoryStep(event.button)) event.preventDefault();
    };
    const go = (event: MouseEvent) => {
      const step = mouseHistoryStep(event.button);
      if (!step) return;
      event.preventDefault();
      if (step === "back") workspace.back();
      else workspace.forward();
    };
    window.addEventListener("mousedown", hold);
    window.addEventListener("mouseup", go);
    return () => {
      window.removeEventListener("mousedown", hold);
      window.removeEventListener("mouseup", go);
    };
  }, [workspace]);
  return (
    <Group gap={0} wrap="nowrap" style={{ flex: "none" }} role="group" aria-label={t("nav.label")}>
      <Tooltip label={withKeys(t("nav.back"), "back")}>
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
      <Tooltip label={withKeys(t("nav.forward"), "forward")}>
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
