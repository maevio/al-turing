// Where the workspace lives (SET-01, D-20): the folder and what kind of place it is, moving it with
// a check first, and going back to the default place if the chosen one is not reachable.
import { Button, Group, Loader, Stack, Text } from "@mantine/core";
import { FolderInput, FolderOpen } from "lucide-react";
import { useState } from "react";
import {
  chooseWorkspaceLocation,
  type LocationCheck,
  moveWorkspace,
  resetToDefaultLocation,
  revealFolder,
  type SettingsView,
} from "../../core/ipc";
import { documents } from "../../core/ydoc";
import { useI18n } from "../../i18n/I18nProvider";
import { InventoryCheck } from "./InventoryCheck";
import { locationName, locationRisk } from "./locationText";
import classes from "./settings.module.css";
import { UnusedAttachments } from "./UnusedAttachments";

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

type Move =
  | { kind: "idle" }
  | { kind: "checked"; check: LocationCheck }
  | { kind: "moving" }
  | { kind: "moved"; newDir: string; oldDir: string }
  | { kind: "error"; message: string };

export function StorageSection({
  settings,
  onChange,
}: {
  settings: SettingsView;
  onChange: (settings: SettingsView) => void;
}) {
  const { t } = useI18n();
  const [move, setMove] = useState<Move>({ kind: "idle" });
  const [defaultChosen, setDefaultChosen] = useState(false);
  const risk = settings.location ? locationRisk(settings.location, t) : null;

  const choose = async () => {
    try {
      const check = await chooseWorkspaceLocation();
      setMove(check ? { kind: "checked", check } : { kind: "idle" });
    } catch (error) {
      setMove({ kind: "error", message: messageOf(error) });
    }
  };

  const confirmMove = async () => {
    setMove({ kind: "moving" });
    try {
      // Everything typed so far must be in the database before it is copied.
      await documents.flushAll();
      const result = await moveWorkspace();
      setMove({ kind: "moved", ...result });
    } catch (error) {
      setMove({ kind: "error", message: messageOf(error) });
    }
  };

  if (!settings.available) {
    return (
      <Stack gap="sm">
        <Text role="alert" c="var(--bw-danger)">
          {t("storage.unavailable", { message: settings.openError ?? "" })}
        </Text>
        {settings.workspaceDir && <Text className={classes.path}>{settings.workspaceDir}</Text>}
        {!settings.defaultLocation && !defaultChosen && (
          <>
            <Text className={classes.muted}>{t("storage.useDefaultHint")}</Text>
            <Group>
              <Button
                variant="default"
                onClick={async () => {
                  onChange(await resetToDefaultLocation());
                  setDefaultChosen(true);
                }}
              >
                {t("storage.useDefault")}
              </Button>
            </Group>
          </>
        )}
        {defaultChosen && <Text role="status">{t("storage.defaultChosen")}</Text>}
      </Stack>
    );
  }

  return (
    <Stack gap="sm">
      <Text className={classes.muted}>{t("storage.intro")}</Text>
      <Text className={classes.path}>{settings.workspaceDir}</Text>
      {settings.location && <Text size="sm">{locationName(settings.location, t)}</Text>}
      {settings.defaultLocation && (
        <Text className={classes.muted}>{t("storage.defaultHint")}</Text>
      )}
      {risk && <div className={classes.warning}>{risk}</div>}
      <Group gap="xs">
        <Button
          variant="default"
          size="xs"
          leftSection={<FolderOpen size={14} />}
          onClick={() => void revealFolder("workspace")}
        >
          {t("storage.reveal")}
        </Button>
        <Button
          variant="default"
          size="xs"
          leftSection={<FolderInput size={14} />}
          disabled={move.kind === "moving"}
          onClick={() => void choose()}
        >
          {t("storage.change")}
        </Button>
      </Group>

      {move.kind === "checked" && (
        <Stack gap="xs" aria-label={t("storage.checkTitle")} role="group">
          <Text fw={600}>{t("storage.checkTitle")}</Text>
          <Text className={classes.path}>{move.check.path}</Text>
          <Text size="sm">{locationName(move.check.location, t)}</Text>
          {locationRisk(move.check.location, t) && (
            <div className={classes.warning}>{locationRisk(move.check.location, t)}</div>
          )}
          {move.check.problem ? (
            <Text role="alert" c="var(--bw-danger)">
              {move.check.problem === "notEmpty"
                ? t("storage.problemNotEmpty")
                : t("storage.problemInsideWorkspace")}
            </Text>
          ) : (
            <>
              <Text className={classes.muted}>{t("storage.moveHint")}</Text>
              <Group>
                <Button onClick={() => void confirmMove()}>{t("storage.move")}</Button>
              </Group>
            </>
          )}
        </Stack>
      )}
      {move.kind === "moving" && (
        <Group gap="sm">
          <Loader size="sm" />
          <Text>{t("storage.moving")}</Text>
        </Group>
      )}
      {move.kind === "moved" && (
        <Stack gap="xs">
          <Text role="status">{t("storage.moved", { path: move.newDir, old: move.oldDir })}</Text>
          <Group>
            <Button onClick={() => window.location.reload()}>{t("storage.reload")}</Button>
          </Group>
        </Stack>
      )}
      {move.kind === "error" && (
        <Text role="alert" c="var(--bw-danger)">
          {t("storage.moveError", { message: move.message })}
        </Text>
      )}
      <InventoryCheck />
      <UnusedAttachments />
    </Stack>
  );
}
