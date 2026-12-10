// The first start (M5-5): what the app is about and the three ways to begin – a first page, an
// import of an export, or a workspace that exists already.
import { Button, Group, Stack, Text, Title } from "@mantine/core";
import { FilePlus2, FolderOpen, Upload } from "lucide-react";
import { useState } from "react";
import { openWorkspaceFolder } from "../core/ipc";
import { useDataActions } from "../features/settings/dataActions";
import { switchAndReload } from "../features/settings/switching";
import type { Welcome } from "../features/settings/useWelcome";
import { useWorkspace } from "../features/workspace/WorkspaceProvider";
import { useI18n } from "../i18n/I18nProvider";
import { mainShortcut } from "../ui/shortcutBindings";
import { useShortcutText } from "../ui/useShortcutText";
import classes from "./Layout.module.css";
import { PRODUCT_NAME } from "./product";

export function WelcomeView({ welcome }: { welcome: Welcome }) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const data = useDataActions();
  const settingsKeys = useShortcutText()(mainShortcut("settings"));
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    const id = await workspace.createPage(null, { title: t("welcome.firstPage") });
    workspace.requestEditorFocus(id);
  };

  return (
    <Stack gap="md" maw={560} aria-labelledby="welcome-title" role="region">
      <Title order={2} id="welcome-title">
        {t("welcome.title", { product: PRODUCT_NAME })}
      </Title>
      <Text>{t("welcome.text")}</Text>
      {welcome.location && (
        <Stack gap={2}>
          <Text size="sm">{t("welcome.location", { path: welcome.location })}</Text>
          <Text className={classes.muted} size="sm">
            {settingsKeys
              ? t("welcome.locationHint", { keys: settingsKeys })
              : t("welcome.locationHintPlain")}
          </Text>
        </Stack>
      )}
      <Group gap="sm">
        <Button leftSection={<FilePlus2 size={16} />} onClick={() => void start()}>
          {t("welcome.start")}
        </Button>
        <Button
          variant="default"
          leftSection={<Upload size={16} />}
          onClick={() => void data.importArchive()}
        >
          {t("welcome.import")}
        </Button>
        <Button
          variant="default"
          leftSection={<FolderOpen size={16} />}
          onClick={() =>
            void switchAndReload(openWorkspaceFolder, (status) =>
              setError(status.kind === "error" ? status.message : null),
            )
          }
        >
          {t("welcome.openExisting")}
        </Button>
      </Group>
      {error && (
        <Text role="alert" c="var(--bw-danger)">
          {t("workspaces.error", { message: error })}
        </Text>
      )}
      <Group>
        <Button variant="subtle" size="xs" onClick={welcome.finish}>
          {t("welcome.skip")}
        </Button>
      </Group>
      {data.dialog}
    </Stack>
  );
}
