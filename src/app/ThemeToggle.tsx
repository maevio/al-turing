// Light or dark design at one click (D-114): the button in the status bar, or ⇧⌘L (Ctrl+Shift+L),
// switches to the other design; the settings also offer "like the system". Mantine keeps the choice
// in localStorage, public/color-scheme.js applies it before the first paint, and the window's own
// frame follows here.
import { ActionIcon, Tooltip, useComputedColorScheme, useMantineColorScheme } from "@mantine/core";
import { Moon, Sun } from "lucide-react";
import { useEffect } from "react";
import { setWindowTheme } from "../core/ipc";
import { useI18n } from "../i18n/I18nProvider";
import { hotkeys, mainShortcut } from "../ui/shortcutBindings";
import { ariaKeys } from "../ui/shortcuts";
import { useShortcutText } from "../ui/useShortcutText";
import { useWindowShortcuts } from "../ui/useWindowShortcuts";

/** Keeps the window frame in step with the chosen design; "auto" hands it back to the system. */
export function useWindowTheme(): void {
  const { colorScheme } = useMantineColorScheme();
  useEffect(() => {
    setWindowTheme(colorScheme === "auto" ? null : colorScheme).catch(() => {
      // An older system without the call keeps its frame; the page itself is switched anyway.
    });
  }, [colorScheme]);
}

export function ThemeToggle() {
  const { t } = useI18n();
  const keyText = useShortcutText();
  const { setColorScheme } = useMantineColorScheme();
  const computed = useComputedColorScheme("light");
  const dark = computed === "dark";
  const toggle = () => setColorScheme(dark ? "light" : "dark");
  useWindowTheme();
  useWindowShortcuts(hotkeys("theme", toggle));

  const label = t(dark ? "theme.toLight" : "theme.toDark");
  const shortcut = mainShortcut("theme");
  const keys = keyText(shortcut);
  return (
    <Tooltip label={keys ? `${label} (${keys})` : label} openDelay={400}>
      <ActionIcon
        variant="subtle"
        color="gray"
        size="sm"
        aria-label={label}
        aria-keyshortcuts={ariaKeys(shortcut)}
        data-scheme={computed}
        onClick={toggle}
      >
        {/* The icon names where the click leads: the moon in light, the sun in dark. */}
        {dark ? <Sun size={15} aria-hidden /> : <Moon size={15} aria-hidden />}
      </ActionIcon>
    </Tooltip>
  );
}
