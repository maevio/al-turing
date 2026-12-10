import { type HotkeyItem, useHotkeys } from "@mantine/hooks";
import { useShortcutBindings } from "./shortcutBindings";

/**
 * Registers keys for the whole window, also while typing in the editor or a field (KB-01). The
 * component renders again when a shortcut is changed (D-149), so the keys it registers follow.
 */
export function useWindowShortcuts(items: HotkeyItem[]): void {
  useShortcutBindings();
  useHotkeys(items, [], true);
}
