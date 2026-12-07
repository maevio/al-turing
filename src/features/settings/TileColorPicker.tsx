// The color of a tile (D-129, D-136): like the accent color, or one of the preset colors, which are
// computed for light and dark so a symbol on them stays readable.
import { useComputedColorScheme } from "@mantine/core";
import { Check } from "lucide-react";
import { useI18n } from "../../i18n/I18nProvider";
import { ACCENT_PRESETS } from "../../ui/accentColors";
import { accentLabel, swatchStyle } from "./AccentPicker";
import classes from "./settings.module.css";

export function TileColorPicker({
  value,
  labelledBy,
  disabled = false,
  onChange,
}: {
  /** A preset's id; null follows the accent color. */
  value: string | null;
  labelledBy: string;
  disabled?: boolean;
  onChange: (value: string | null) => void;
}) {
  const { t } = useI18n();
  const scheme = useComputedColorScheme("light");
  return (
    <fieldset className={classes.swatches} aria-labelledby={labelledBy}>
      <button
        type="button"
        className={classes.swatch}
        data-follow
        disabled={disabled}
        aria-label={t("workspaceLook.followAccent")}
        aria-pressed={value === null}
        title={t("workspaceLook.followAccent")}
        onClick={() => onChange(null)}
      />
      {ACCENT_PRESETS.map((preset) => (
        <button
          key={preset.id}
          type="button"
          className={classes.swatch}
          style={swatchStyle(preset.id, scheme)}
          disabled={disabled}
          aria-label={t(accentLabel(preset.id))}
          aria-pressed={value === preset.id}
          title={t(accentLabel(preset.id))}
          onClick={() => onChange(preset.id)}
        >
          {value === preset.id && <Check size={14} strokeWidth={3} aria-hidden />}
        </button>
      ))}
    </fieldset>
  );
}
