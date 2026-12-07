// The accent color (D-129): a ring of presets and a color of one's own. Each is shown as it looks in
// the current mode; the choice belongs to this device, like light or dark.
import { ColorInput, Stack, Text, useComputedColorScheme } from "@mantine/core";
import { Check } from "lucide-react";
import type { CSSProperties } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import { ACCENT_PRESETS, accentColors, isHexColor } from "../../ui/accentColors";
import { setAccent, useAppearance } from "../../ui/appearance";
import classes from "./settings.module.css";

/** The swatch of a preset or color id as it looks in this mode. */
export function swatchStyle(choice: string, scheme: "light" | "dark"): CSSProperties {
  const colors = accentColors(choice)[scheme];
  return { "--bw-swatch": colors.accent, "--bw-swatch-text": colors.accentText } as CSSProperties;
}

export const accentLabel = (id: string) => `accent.${id}` as MessageKey;

export function AccentPicker() {
  const { t } = useI18n();
  const scheme = useComputedColorScheme("light");
  const { accent } = useAppearance();
  const custom = isHexColor(accent) ? accent : "";

  return (
    <Stack gap="xs">
      <Text fw={600} id="appearance-accent">
        {t("appearance.accent")}
      </Text>
      <fieldset className={classes.swatches} aria-labelledby="appearance-accent">
        {ACCENT_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={classes.swatch}
            style={swatchStyle(preset.id, scheme)}
            aria-label={t(accentLabel(preset.id))}
            aria-pressed={accent === preset.id}
            title={t(accentLabel(preset.id))}
            onClick={() => setAccent(preset.id)}
          >
            {accent === preset.id && <Check size={14} strokeWidth={3} aria-hidden />}
          </button>
        ))}
      </fieldset>
      <ColorInput
        label={t("appearance.customAccent")}
        placeholder="#3366cc"
        format="hex"
        withEyeDropper={false}
        w={220}
        value={custom}
        onChangeEnd={(value) => isHexColor(value) && setAccent(value)}
      />
      <Text size="sm" className={classes.muted}>
        {t("appearance.accentHint")}
      </Text>
    </Stack>
  );
}
