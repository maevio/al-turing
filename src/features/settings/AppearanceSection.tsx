// Appearance on this device (D-114, D-129, D-134): light, dark or like the system, the accent color, how
// much of the desktop shows through and how large the window shows its content. The design also sits in the status bar; here it can be handed back to
// the system, which the button there does not offer.
import { SegmentedControl, Stack, Text, useMantineColorScheme } from "@mantine/core";
import { Monitor, Moon, Sun } from "lucide-react";
import type { ReactNode } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { mainShortcut } from "../../ui/shortcutBindings";
import { useShortcutText } from "../../ui/useShortcutText";
import { AccentPicker } from "./AccentPicker";
import classes from "./settings.module.css";
import { TranslucencySetting } from "./TranslucencySetting";
import { ZoomSetting } from "./ZoomSetting";

type Scheme = "light" | "dark" | "auto";
const isScheme = (value: string): value is Scheme =>
  value === "light" || value === "dark" || value === "auto";

function Choice({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <span className={classes.choice}>
      {icon}
      {text}
    </span>
  );
}

export function AppearanceSection() {
  const { t } = useI18n();
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const keys = useShortcutText()(mainShortcut("theme"));

  return (
    <Stack gap="lg">
      <Stack gap="xs">
        <Text fw={600} id="appearance-theme">
          {t("appearance.theme")}
        </Text>
        <SegmentedControl
          aria-labelledby="appearance-theme"
          className={classes.wideChoice}
          value={colorScheme}
          onChange={(value) => isScheme(value) && setColorScheme(value)}
          data={[
            {
              value: "light",
              label: <Choice icon={<Sun size={14} aria-hidden />} text={t("appearance.light")} />,
            },
            {
              value: "dark",
              label: <Choice icon={<Moon size={14} aria-hidden />} text={t("appearance.dark")} />,
            },
            {
              value: "auto",
              label: (
                <Choice icon={<Monitor size={14} aria-hidden />} text={t("appearance.auto")} />
              ),
            },
          ]}
        />
        <Text size="sm" className={classes.muted}>
          {keys ? t("appearance.themeHint", { keys }) : t("appearance.themeHintButton")}
        </Text>
      </Stack>
      <AccentPicker />
      <TranslucencySetting />
      <ZoomSetting />
    </Stack>
  );
}
