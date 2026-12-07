// Network and privacy (SET-10, OFF-01): the app sends nothing anywhere. Features that would use
// the network are listed with their switch – all off, and none of them exists yet.
import { Stack, Switch, Text } from "@mantine/core";
import type { SettingsView } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import classes from "./settings.module.css";

const FEATURES: { key: keyof SettingsView["network"]; label: MessageKey; hint: MessageKey }[] = [
  { key: "linkPreviews", label: "network.linkPreviews", hint: "network.linkPreviewsHint" },
  { key: "remoteImages", label: "network.remoteImages", hint: "network.remoteImagesHint" },
  { key: "updateCheck", label: "network.updateCheck", hint: "network.updateCheckHint" },
];

export function NetworkSection({ settings }: { settings: SettingsView }) {
  const { t } = useI18n();
  return (
    <Stack gap="md">
      <Text>{t("network.intro")}</Text>
      <Text fw={600}>{t("network.features")}</Text>
      {FEATURES.map((feature) => (
        <Switch
          key={feature.key}
          checked={settings.network[feature.key]}
          disabled
          label={t(feature.label)}
          description={`${t(feature.hint)} ${t("network.notAvailable")}`}
          onChange={() => undefined}
        />
      ))}
      <Text className={classes.muted}>{t("network.links")}</Text>
    </Stack>
  );
}
