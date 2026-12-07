// Backups (SET-06, OFF-05): how often, a second place, "back up now", the list with a test restore
// ("check") and restoring one – the current state is backed up first.
import { Button, Group, Loader, Modal, Select, Stack, Text } from "@mantine/core";
import { FolderOpen, RotateCcw, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  type BackupInfo,
  backupNow,
  chooseSecondLocation,
  clearSecondLocation,
  listBackups,
  restoreBackup,
  revealFolder,
  type SettingsView,
  setBackupInterval,
  verifyBackup,
} from "../../core/ipc";
import { documents } from "../../core/ydoc";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import { formatMoment, useDateFormats } from "../../ui/dateFormat";
import { formatSize } from "../../ui/format";
import { locationName } from "./locationText";
import classes from "./settings.module.css";

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

const INTERVAL_KEYS: Record<number, MessageKey> = {
  15: "backups.every15",
  30: "backups.every30",
  60: "backups.every60",
  240: "backups.every240",
  1440: "backups.every1440",
};

type Note = { kind: "busy" | "done" | "error"; text: string } | null;

export function BackupSection({
  settings,
  onChange,
}: {
  settings: SettingsView;
  onChange: (settings: SettingsView) => void;
}) {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const [backups, setBackups] = useState<BackupInfo[] | null>(null);
  const [note, setNote] = useState<Note>(null);
  // Result of "check" per backup file.
  const [checked, setChecked] = useState<Record<string, string>>({});
  const [restoring, setRestoring] = useState<BackupInfo | null>(null);
  const [restoreNote, setRestoreNote] = useState<Note>(null);
  const formatDate = (ms: number) => formatMoment(ms, language, formats);

  const reload = useCallback(
    () =>
      listBackups().then(setBackups, (error: unknown) =>
        setNote({ kind: "error", text: t("backups.error", { message: messageOf(error) }) }),
      ),
    [t],
  );
  useEffect(() => {
    void reload();
  }, [reload]);

  const runNow = async () => {
    setNote({ kind: "busy", text: t("backups.running") });
    try {
      await documents.flushAll();
      const result = await backupNow();
      const parts = [
        result.created
          ? t("backups.created", { date: formatDate(result.created.createdAt) })
          : t("backups.unchanged"),
      ];
      if (result.mirrored) parts.push(t("backups.mirrored"));
      if (result.mirrorError) parts.push(t("backups.mirrorError", { message: result.mirrorError }));
      setNote({ kind: result.mirrorError ? "error" : "done", text: parts.join(" ") });
      await reload();
    } catch (error) {
      setNote({ kind: "error", text: t("backups.error", { message: messageOf(error) }) });
    }
  };

  const check = async (backup: BackupInfo) => {
    try {
      await verifyBackup(backup.file);
      setChecked((current) => ({ ...current, [backup.file]: t("backups.verified") }));
    } catch (error) {
      setChecked((current) => ({
        ...current,
        [backup.file]: t("backups.verifyError", { message: messageOf(error) }),
      }));
    }
  };

  const restore = async () => {
    if (!restoring) return;
    setRestoreNote({ kind: "busy", text: t("backups.restoring") });
    try {
      // Everything typed so far goes into the backup of the current state.
      await documents.flushAll();
      await restoreBackup(restoring.file);
      // The open pages show the old state; start fresh from the restored database.
      window.location.reload();
    } catch (error) {
      setRestoreNote({
        kind: "error",
        text: t("backups.restoreError", { message: messageOf(error) }),
      });
    }
  };

  return (
    <Stack gap="md">
      <Text className={classes.muted}>{t("backups.intro")}</Text>
      <Select
        label={t("backups.interval")}
        allowDeselect={false}
        value={String(settings.backupIntervalMinutes)}
        data={settings.backupIntervals.map((minutes) => ({
          value: String(minutes),
          label: t(INTERVAL_KEYS[minutes] ?? "backups.every60"),
        }))}
        onChange={async (value) => value && onChange(await setBackupInterval(Number(value)))}
        w={240}
      />
      <Text className={classes.muted}>{t("backups.retention")}</Text>

      <Stack gap="xs">
        <Text fw={600}>{t("backups.secondTitle")}</Text>
        <Text className={classes.muted}>{t("backups.secondHint")}</Text>
        {settings.secondLocation ? (
          <>
            <Text className={classes.path}>{settings.secondLocation}</Text>
            {settings.secondLocationKind && (
              <Text size="sm">{locationName(settings.secondLocationKind, t)}</Text>
            )}
          </>
        ) : (
          <Text size="sm">{t("backups.secondNone")}</Text>
        )}
        <Group gap="xs">
          <Button
            variant="default"
            size="xs"
            onClick={async () => {
              const changed = await chooseSecondLocation();
              if (changed) onChange(changed);
            }}
          >
            {settings.secondLocation ? t("backups.secondChange") : t("backups.secondChoose")}
          </Button>
          {settings.secondLocation && (
            <>
              <Button
                variant="default"
                size="xs"
                leftSection={<FolderOpen size={14} />}
                onClick={() => void revealFolder("secondLocation")}
              >
                {t("storage.reveal")}
              </Button>
              <Button
                variant="subtle"
                size="xs"
                onClick={async () => onChange(await clearSecondLocation())}
              >
                {t("backups.secondClear")}
              </Button>
            </>
          )}
        </Group>
      </Stack>

      {settings.backupProblem && (
        <Text role="alert" c="var(--bw-danger)" size="sm">
          {t("backups.problem", { message: settings.backupProblem })}
        </Text>
      )}
      <Group gap="xs">
        <Button onClick={() => void runNow()} disabled={note?.kind === "busy"}>
          {t("backups.now")}
        </Button>
        <Button
          variant="default"
          leftSection={<FolderOpen size={14} />}
          onClick={() => void revealFolder("backups")}
        >
          {t("backups.revealFolder")}
        </Button>
      </Group>
      {note && (
        <Group gap="sm">
          {note.kind === "busy" && <Loader size="xs" />}
          <Text
            role={note.kind === "error" ? "alert" : "status"}
            c={note.kind === "error" ? "var(--bw-danger)" : undefined}
            size="sm"
          >
            {note.text}
          </Text>
        </Group>
      )}

      <Stack gap="xs">
        <Text fw={600}>{t("backups.list")}</Text>
        {backups === null && <Loader size="xs" />}
        {backups?.length === 0 && <Text size="sm">{t("backups.empty")}</Text>}
        <ul className={classes.list} aria-label={t("backups.list")}>
          {backups?.map((backup) => (
            <li key={backup.file} className={classes.row}>
              <div className={classes.grow}>
                <Text size="sm">{formatDate(backup.createdAt)}</Text>
                <Text className={classes.muted}>
                  {formatSize(backup.size, language)}
                  {backup.beforeUpdate ? ` · ${t("backups.beforeUpdate")}` : ""}
                  {checked[backup.file] ? ` · ${checked[backup.file]}` : ""}
                </Text>
              </div>
              <Button
                variant="subtle"
                size="compact-xs"
                leftSection={<ShieldCheck size={12} />}
                onClick={() => void check(backup)}
              >
                {t("backups.verify")}
              </Button>
              <Button
                variant="subtle"
                size="compact-xs"
                leftSection={<RotateCcw size={12} />}
                onClick={() => {
                  setRestoreNote(null);
                  setRestoring(backup);
                }}
              >
                {t("backups.restore")}
              </Button>
            </li>
          ))}
        </ul>
      </Stack>

      <Modal
        opened={restoring !== null}
        onClose={() => restoreNote?.kind !== "busy" && setRestoring(null)}
        title={t("backups.confirmTitle")}
      >
        <Stack gap="sm">
          <Text>
            {t("backups.confirmText", { date: restoring ? formatDate(restoring.createdAt) : "" })}
          </Text>
          {restoreNote && (
            <Text
              role={restoreNote.kind === "error" ? "alert" : "status"}
              c={restoreNote.kind === "error" ? "var(--bw-danger)" : undefined}
            >
              {restoreNote.text}
            </Text>
          )}
          <Group justify="flex-end">
            <Button
              variant="default"
              disabled={restoreNote?.kind === "busy"}
              onClick={() => setRestoring(null)}
            >
              {t("backups.cancel")}
            </Button>
            <Button
              color="var(--bw-danger)"
              disabled={restoreNote?.kind === "busy"}
              onClick={() => void restore()}
            >
              {t("backups.confirm")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
