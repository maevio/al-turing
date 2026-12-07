// The sidebar in the settings (D-131): every entry between the start page and the page tree, the
// hidden ones too, with a box to show it and arrows to move it. The same as dragging in the sidebar,
// in a form that also works with the keyboard and a screen reader.
import { ActionIcon, Button, Checkbox, Stack, Text } from "@mantine/core";
import { ArrowDown, ArrowUp, RotateCcw } from "lucide-react";
import { useI18n } from "../../i18n/I18nProvider";
import { openSettings } from "../settings/openSettings";
import classes from "./Sidebar.module.css";
import {
  DEFAULT_SIDEBAR_ITEMS,
  ITEM_LABELS,
  setSidebarItems,
  shiftItem,
  updateSidebarItems,
  useSidebarItems,
  withHidden,
} from "./sidebarItems";

/** Opens the settings at this part, e.g. from the context menu of an entry in the sidebar. */
export function revealSidebarItemsSetting(): void {
  openSettings("sidebar");
}

export function SidebarItemsSetting() {
  const { t } = useI18n();
  const items = useSidebarItems();
  const isDefault =
    items.hidden.length === 0 &&
    items.order.every((id, at) => DEFAULT_SIDEBAR_ITEMS.order[at] === id);
  return (
    <Stack gap="xs">
      <Text fw={600} id="sidebar-items">
        {t("sidebarItems.title")}
      </Text>
      <Text size="sm" c="var(--bw-text-muted)">
        {t("sidebarItems.hint")}
      </Text>
      <ul className={classes.itemSettings} aria-labelledby="sidebar-items">
        {items.order.map((id, at) => {
          const name = t(ITEM_LABELS[id]);
          return (
            <li key={id} className={classes.itemSetting}>
              <Checkbox
                size="sm"
                label={name}
                checked={!items.hidden.includes(id)}
                onChange={(event) => {
                  const shown = event.currentTarget.checked;
                  updateSidebarItems((current) => withHidden(current, id, !shown));
                }}
                className={classes.itemSettingLabel}
              />
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={t("sidebarItems.moveUpNamed", { name })}
                disabled={at === 0}
                onClick={() => updateSidebarItems((current) => shiftItem(current, id, -1, false))}
              >
                <ArrowUp size={14} />
              </ActionIcon>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={t("sidebarItems.moveDownNamed", { name })}
                disabled={at === items.order.length - 1}
                onClick={() => updateSidebarItems((current) => shiftItem(current, id, 1, false))}
              >
                <ArrowDown size={14} />
              </ActionIcon>
            </li>
          );
        })}
      </ul>
      <Button
        variant="subtle"
        color="gray"
        size="compact-sm"
        leftSection={<RotateCcw size={14} />}
        disabled={isDefault}
        onClick={() => setSidebarItems(DEFAULT_SIDEBAR_ITEMS)}
        className={classes.itemSettingsReset}
      >
        {t("sidebarItems.reset")}
      </Button>
    </Stack>
  );
}
