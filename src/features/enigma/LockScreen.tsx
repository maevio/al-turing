// The locked vault (M23-3): making a new one with a master password, or unlocking the one that
// is there.
import { Button, Checkbox, List, PasswordInput, Stack, Text } from "@mantine/core";
import { KeyRound, LockOpen } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { enigmaCreate, enigmaStrength, enigmaUnlock } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./enigma.module.css";
import { errorKey } from "./enigmaModel";
import { StrengthMeter } from "./StrengthMeter";
import type { Vault } from "./useVault";

/** Shortest master password the core takes (session.rs). */
export const MIN_MASTER_PASSWORD = 10;
/** Weakest estimate the core takes for a master password. */
export const MIN_MASTER_STRENGTH = 2;

/** The estimate for a password being typed, asked for shortly after the last key. */
export function useStrength(password: string): number | null {
  const [score, setScore] = useState<number | null>(null);
  useEffect(() => {
    if (!password) {
      setScore(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      enigmaStrength(password).then(
        (next) => live && setScore(next),
        () => live && setScore(null),
      );
    }, 150);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [password]);
  return score;
}

function SetupForm({ vault }: { vault: Vault }) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const score = useStrength(password);
  const longEnough = [...password].length >= MIN_MASTER_PASSWORD;
  const strongEnough = score !== null && score >= MIN_MASTER_STRENGTH;
  const same = password === repeat;
  const ready = longEnough && strongEnough && same && understood && !busy;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    enigmaCreate(password)
      .then(vault.setStatus, (failure) => setError(t(errorKey(failure))))
      .finally(() => setBusy(false));
  };

  return (
    <form className={classes.lockCard} onSubmit={submit} aria-label={t("enigma.setup.title")}>
      <h1 className={classes.lockTitle}>{t("enigma.title")}</h1>
      <p className={classes.lockHint}>{t("enigma.setup.intro")}</p>
      <Stack gap="sm">
        <PasswordInput
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          label={t("enigma.setup.password")}
          description={t("enigma.setup.passwordHint", { count: MIN_MASTER_PASSWORD })}
          value={password}
          onChange={(event) => setPassword(event.currentTarget.value)}
          autoComplete="new-password"
          autoFocus
        />
        <StrengthMeter score={score} />
        {password !== "" && longEnough && score !== null && !strongEnough && (
          <Text size="sm" c="var(--bw-danger)">
            {t("enigma.error.tooWeak")}
          </Text>
        )}
        <PasswordInput
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          label={t("enigma.setup.repeat")}
          value={repeat}
          onChange={(event) => setRepeat(event.currentTarget.value)}
          error={repeat !== "" && !same ? t("enigma.setup.mismatch") : undefined}
          autoComplete="new-password"
        />
        <div className={classes.warning} role="note">
          <strong>{t("enigma.setup.noRecoveryTitle")}</strong>
          <List size="sm" spacing={2}>
            <List.Item>{t("enigma.setup.noRecovery")}</List.Item>
            <List.Item>{t("enigma.setup.advice")}</List.Item>
          </List>
        </div>
        <Checkbox
          label={t("enigma.setup.understood")}
          checked={understood}
          onChange={(event) => setUnderstood(event.currentTarget.checked)}
        />
        {error && (
          <Text c="var(--bw-danger)" role="alert">
            {error}
          </Text>
        )}
        <Button type="submit" disabled={!ready} loading={busy} leftSection={<KeyRound size={16} />}>
          {t("enigma.setup.create")}
        </Button>
      </Stack>
    </form>
  );
}

function UnlockForm({ vault }: { vault: Vault }) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // After wrong passwords the next one is only taken after a wait; counted down here.
  const [wait, setWait] = useState(0);
  const waitSeconds = vault.status?.waitSeconds ?? 0;
  useEffect(() => {
    setWait(waitSeconds);
    if (waitSeconds <= 0) return;
    const until = Date.now() + waitSeconds * 1000;
    const timer = setInterval(() => {
      setWait(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    }, 500);
    return () => clearInterval(timer);
  }, [waitSeconds]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!password || busy || wait > 0) return;
    setBusy(true);
    setError(null);
    enigmaUnlock(password)
      .then(
        (status) => {
          setPassword("");
          vault.setStatus(status);
        },
        (failure) => {
          setError(t(errorKey(failure)));
          // The wait after wrong passwords shows in the state.
          void vault.refresh();
        },
      )
      .finally(() => setBusy(false));
  };

  return (
    <form className={classes.lockCard} onSubmit={submit} aria-label={t("enigma.unlock.title")}>
      <h1 className={classes.lockTitle}>{t("enigma.title")}</h1>
      <p className={classes.lockHint}>{t("enigma.unlock.intro")}</p>
      <Stack gap="sm">
        <PasswordInput
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          label={t("enigma.unlock.password")}
          value={password}
          onChange={(event) => setPassword(event.currentTarget.value)}
          autoComplete="current-password"
          autoFocus
        />
        {error && (
          <Text c="var(--bw-danger)" role="alert">
            {error}
          </Text>
        )}
        {wait > 0 && (
          <Text size="sm" c="var(--bw-text-muted)" role="status">
            {t("enigma.unlock.wait", { seconds: wait })}
          </Text>
        )}
        <Button
          type="submit"
          disabled={!password || wait > 0}
          loading={busy}
          leftSection={<LockOpen size={16} />}
        >
          {t("enigma.unlock.submit")}
        </Button>
      </Stack>
    </form>
  );
}

export function LockScreen({ vault }: { vault: Vault }) {
  return (
    <div className={classes.lock}>
      {vault.status?.exists ? <UnlockForm vault={vault} /> : <SetupForm vault={vault} />}
    </div>
  );
}
