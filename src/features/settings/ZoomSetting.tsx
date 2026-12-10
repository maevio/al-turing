// The size of the window's content on this device (D-134, SET-03): a step smaller or larger, as with
// the keys, and back to the usual size.
import { ActionIcon, Button, Group, Stack, Text } from "@mantine/core";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { useI18n } from "../../i18n/I18nProvider";
import {
  DEFAULT_ZOOM,
  setInterfaceZoom,
  stepInterfaceZoom,
  useInterfaceZoom,
  ZOOM_STEPS,
  zoomPercent,
} from "../../ui/interfaceZoom";
import { mainShortcut } from "../../ui/shortcutBindings";
import { useShortcutText } from "../../ui/useShortcutText";
import classes from "./settings.module.css";

export function ZoomSetting() {
  const { t } = useI18n();
  const zoom = useInterfaceZoom();
  const keyText = useShortcutText();
  return (
    <Stack gap="xs">
      <Text fw={600} id="appearance-zoom">
        {t("zoom.title")}
      </Text>
      <Group gap="xs" role="group" aria-labelledby="appearance-zoom">
        <ActionIcon
          variant="default"
          aria-label={t("zoom.smaller")}
          disabled={zoom === ZOOM_STEPS[0]}
          onClick={() => stepInterfaceZoom(-1)}
        >
          <Minus size={14} />
        </ActionIcon>
        <Text className={classes.zoomValue} aria-live="polite">
          {t("zoom.percent", { value: zoomPercent(zoom) })}
        </Text>
        <ActionIcon
          variant="default"
          aria-label={t("zoom.larger")}
          disabled={zoom === ZOOM_STEPS[ZOOM_STEPS.length - 1]}
          onClick={() => stepInterfaceZoom(1)}
        >
          <Plus size={14} />
        </ActionIcon>
        <Button
          variant="subtle"
          color="gray"
          size="compact-sm"
          leftSection={<RotateCcw size={14} />}
          disabled={zoom === DEFAULT_ZOOM}
          onClick={() => setInterfaceZoom(DEFAULT_ZOOM)}
        >
          {t("zoom.reset")}
        </Button>
      </Group>
      <Text size="sm" className={classes.muted}>
        {t("zoom.hint", {
          larger: keyText(mainShortcut("zoomIn")),
          smaller: keyText(mainShortcut("zoomOut")),
          reset: keyText(mainShortcut("zoomReset")),
        })}
      </Text>
    </Stack>
  );
}
