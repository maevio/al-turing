// The dialogs of the unlocked vault (M23-3, M23-4): its settings, changing the master password,
// the warning before a CSV import, the password of another vault and removing entries for good.
import {
  Button,
  Checkbox,
  Group,
  Modal,
  NumberInput,
  PasswordInput,
  Stack,
  Switch,
  Text,
} from "@mantine/core";
import { type FormEvent, useEffect, useState } from "react";
import {
  enigmaChangePassword,
  enigmaImportVault,
  enigmaSetSettings,
  type PasswordChanged,
  type VaultMergeCount,
  type VaultSettings,
  type VaultStatus,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./enigma.module.css";
import { errorKey } from "./enigmaModel";
import { MIN_MASTER_PASSWORD, MIN_MASTER_STRENGTH, useStrength } from "./LockScreen";
import { StrengthMeter } from "./StrengthMeter";

interface DialogProps {
  opened: boolean;
  onClose: () => void;
}

export function SettingsDialog({
  opened,
  onClose,
  settings,
  onSaved,
}: DialogProps & { settings: VaultSettings; onSaved: (status: VaultStatus) => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(settings);
  const [error, setError] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: starts from the stored values each time it opens.
  useEffect(() => {
    if (opened) {
      setDraft(settings);
      setError(null);
    }
  }, [opened]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    enigmaSetSettings(draft).then(
      (status) => {
        onSaved(status);
        onClose();
      },
      (failure) => setError(t(errorKey(failure))),
    );
  };
  const number = (value: number | string, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) ? value : fallback;

  return (
    <Modal opened={opened} onClose={onClose} title={t("enigma.settings.title")}>
      <form onSubmit={submit}>
        <Stack gap="sm">
          <NumberInput
            label={t("enigma.settings.autoLock")}
            description={t("enigma.settings.autoLockHint")}
            min={1}
            max={240}
            value={draft.autoLockMinutes}
            onChange={(value) => setDraft({ ...draft, autoLockMinutes: number(value, 5) })}
          />
          <Switch
            label={t("enigma.settings.lockOnLeave")}
            checked={draft.lockOnLeave}
            onChange={(event) => setDraft({ ...draft, lockOnLeave: event.currentTarget.checked })}
          />
          <NumberInput
            label={t("enigma.settings.clipboard")}
            description={t("enigma.settings.clipboardHint")}
            min={5}
            max={600}
            value={draft.clipboardSeconds}
            onChange={(value) => setDraft({ ...draft, clipboardSeconds: number(value, 30) })}
          />
          {error && (
            <Text c="var(--bw-danger)" role="alert">
              {error}
            </Text>
          )}
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit">{t("enigma.settings.save")}</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

export function ChangePasswordDialog({
  opened,
  onClose,
  onChanged,
}: DialogProps & { onChanged: (changed: PasswordChanged) => void }) {
  const { t } = useI18n();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [removeBackups, setRemoveBackups] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const score = useStrength(next);
  useEffect(() => {
    if (opened) return;
    setCurrent("");
    setNext("");
    setRepeat("");
    setRemoveBackups(false);
    setError(null);
  }, [opened]);
  const ready =
    current !== "" &&
    [...next].length >= MIN_MASTER_PASSWORD &&
    score !== null &&
    score >= MIN_MASTER_STRENGTH &&
    next === repeat &&
    !busy;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    enigmaChangePassword(current, next, removeBackups)
      .then(
        (changed) => {
          onChanged(changed);
          onClose();
        },
        (failure) => setError(t(errorKey(failure))),
      )
      .finally(() => setBusy(false));
  };

  return (
    <Modal opened={opened} onClose={onClose} title={t("enigma.master.title")}>
      <form onSubmit={submit}>
        <Stack gap="sm">
          <PasswordInput
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            label={t("enigma.master.current")}
            value={current}
            onChange={(event) => setCurrent(event.currentTarget.value)}
            autoComplete="current-password"
            data-autofocus
          />
          <PasswordInput
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            label={t("enigma.master.new")}
            description={t("enigma.setup.passwordHint", { count: MIN_MASTER_PASSWORD })}
            value={next}
            onChange={(event) => setNext(event.currentTarget.value)}
            autoComplete="new-password"
          />
          <StrengthMeter score={score} />
          <PasswordInput
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            label={t("enigma.setup.repeat")}
            value={repeat}
            onChange={(event) => setRepeat(event.currentTarget.value)}
            error={repeat !== "" && next !== repeat ? t("enigma.setup.mismatch") : undefined}
            autoComplete="new-password"
          />
          <div className={classes.warning} role="note">
            {t("enigma.master.backupsHint")}
          </div>
          <Checkbox
            label={t("enigma.master.removeBackups")}
            checked={removeBackups}
            onChange={(event) => setRemoveBackups(event.currentTarget.checked)}
          />
          {error && (
            <Text c="var(--bw-danger)" role="alert">
              {error}
            </Text>
          )}
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={!ready} loading={busy}>
              {t("enigma.master.submit")}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

/** A CSV export of a browser is plain text: said before the file is picked. */
export function CsvWarningDialog({
  opened,
  onClose,
  onContinue,
}: DialogProps & { onContinue: () => void }) {
  const { t } = useI18n();
  return (
    <Modal opened={opened} onClose={onClose} title={t("enigma.csv.title")}>
      <Stack gap="sm">
        <Text>{t("enigma.csv.intro")}</Text>
        <div className={classes.warning} role="note">
          {t("enigma.csv.warning")}
        </div>
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            onClick={() => {
              onClose();
              onContinue();
            }}
          >
            {t("enigma.csv.choose")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** The master password of another vault file whose entries are taken in. */
export function ImportVaultDialog({
  fileName,
  onClose,
  onImported,
}: {
  /** The picked file; null keeps the dialog closed. */
  fileName: string | null;
  onClose: () => void;
  onImported: (count: VaultMergeCount) => void;
}) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (fileName !== null) return;
    setPassword("");
    setError(null);
  }, [fileName]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    enigmaImportVault(password)
      .then(
        (count) => {
          onImported(count);
          onClose();
        },
        (failure) => setError(t(errorKey(failure))),
      )
      .finally(() => setBusy(false));
  };

  return (
    <Modal opened={fileName !== null} onClose={onClose} title={t("enigma.importVault.title")}>
      <form onSubmit={submit}>
        <Stack gap="sm">
          <Text>{t("enigma.importVault.intro", { file: fileName ?? "" })}</Text>
          <PasswordInput
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            label={t("enigma.importVault.password")}
            value={password}
            onChange={(event) => setPassword(event.currentTarget.value)}
            autoComplete="off"
            data-autofocus
          />
          {error && (
            <Text c="var(--bw-danger)" role="alert">
              {error}
            </Text>
          )}
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={!password} loading={busy}>
              {t("enigma.importVault.submit")}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

/** Removing for good is asked for by name; nothing brings the entry back afterwards. */
export function PurgeDialog({
  title,
  onClose,
  onConfirm,
}: {
  /** The entry's title; null keeps the dialog closed. */
  title: string | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  return (
    <Modal opened={title !== null} onClose={onClose} title={t("enigma.purge.title")}>
      <Stack gap="sm">
        <Text>{t("enigma.purge.text", { title: title ?? "" })}</Text>
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button color="red" onClick={onConfirm}>
            {t("enigma.purge.confirm")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
