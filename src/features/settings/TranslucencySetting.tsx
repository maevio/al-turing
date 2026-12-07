// How much of the desktop shows through the sidebar (D-129). Only macOS draws the window's material
// behind the page; elsewhere the setting says so instead of offering a slider that does nothing.
import { Slider, Stack, Text } from "@mantine/core";
import { windowTranslucencySupported } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { setTranslucency, useAppearance } from "../../ui/appearance";
import classes from "./settings.module.css";

export function TranslucencySetting() {
  const { t } = useI18n();
  const { translucency } = useAppearance();
  const supported = windowTranslucencySupported();

  return (
    <Stack gap="xs">
      <Text fw={600} id="appearance-translucency">
        {t("appearance.translucency")}
      </Text>
      {supported ? (
        <>
          <Slider
            aria-labelledby="appearance-translucency"
            maw={360}
            min={0}
            max={100}
            step={5}
            value={translucency}
            onChange={setTranslucency}
            label={(value) => (value === 0 ? t("appearance.translucencyOff") : `${value} %`)}
            marks={[
              { value: 0, label: t("appearance.translucencyOff") },
              { value: 100, label: t("appearance.translucencyStrong") },
            ]}
            mb="md"
          />
          <Text size="sm" className={classes.muted}>
            {t("appearance.translucencyHint")}
          </Text>
        </>
      ) : (
        <Text size="sm" className={classes.muted}>
          {t("appearance.translucencyUnsupported")}
        </Text>
      )}
    </Stack>
  );
}
