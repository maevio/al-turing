import { useCallback, useMemo } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { type Shortcut, shortcutText } from "./shortcuts";

/** Writes shortcuts with the key names of the chosen language (Strg, Umschalt … or ⌘ on macOS). */
export function useShortcutText(): (shortcut: Shortcut) => string {
  const { t } = useI18n();
  const names = useMemo(
    () => ({
      mod: t("keys.mod"),
      alt: t("keys.alt"),
      shift: t("keys.shift"),
      space: t("keys.space"),
    }),
    [t],
  );
  return useCallback((shortcut: Shortcut) => shortcutText(shortcut, names), [names]);
}
