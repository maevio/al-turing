import { useCallback, useMemo } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { mainShortcut, useShortcutBindings } from "./shortcutBindings";
import type { ShortcutId } from "./shortcutCatalog";
import { type Shortcut, shortcutText } from "./shortcuts";

/**
 * Writes shortcuts with the key names of the chosen language (Strg, Umschalt … or ⌘ on macOS); a
 * shortcut without a key gives "". A component using it renders again when a shortcut is changed
 * (D-149), so the keys it shows follow.
 */
export function useShortcutText(): (shortcut: Shortcut | undefined) => string {
  const { t } = useI18n();
  useShortcutBindings();
  const names = useMemo(
    () => ({
      mod: t("keys.mod"),
      alt: t("keys.alt"),
      shift: t("keys.shift"),
      space: t("keys.space"),
    }),
    [t],
  );
  return useCallback(
    (shortcut: Shortcut | undefined) => (shortcut ? shortcutText(shortcut, names) : ""),
    [names],
  );
}

/** "Label (keys)" for a tooltip, or the label alone when the shortcut has no key. */
export function useShortcutLabel(): (label: string, id: ShortcutId) => string {
  const keyText = useShortcutText();
  return useCallback(
    (label: string, id: ShortcutId) => {
      const keys = keyText(mainShortcut(id));
      return keys ? `${label} (${keys})` : label;
    },
    [keyText],
  );
}
