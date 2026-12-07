// Save state and last backup in the status bar (OFF-12, BH-SAVE-04); a failed backup shows as a warning
// that leads to the backup settings (D-125).
import { Tooltip, UnstyledButton } from "@mantine/core";
import { AlertTriangle, Check, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { BACKUP_DONE_EVENT, type BackupStatus, backupStatus } from "../core/ipc";
import { openSettings } from "../features/settings/openSettings";
import { useI18n } from "../i18n/I18nProvider";
import { formatMoment, useDateFormats } from "../ui/dateFormat";
import classes from "./SaveStatusIndicator.module.css";
import { useSaveState } from "./useSaveState";

// "Saved" is shown only after Rust confirmed and nothing changed for this long; while typing the
// label would otherwise flicker with every keystroke. "Saving" is shown at once.
const SAVED_SETTLE_MS = 300;
const BACKUP_REFRESH_MS = 60_000;

type Shown = "saved" | "saving" | "error" | "journaled";

const NO_BACKUP: BackupStatus = { lastBackupAt: null, problem: null };

function useBackupStatus(): BackupStatus {
  const [status, setStatus] = useState<BackupStatus>(NO_BACKUP);
  useEffect(() => {
    let active = true;
    const load = () =>
      backupStatus()
        .then((next) => active && setStatus(next))
        .catch(() => undefined);
    void load();
    const timer = setInterval(load, BACKUP_REFRESH_MS);
    window.addEventListener(BACKUP_DONE_EVENT, load);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener(BACKUP_DONE_EVENT, load);
    };
  }, []);
  return status;
}

export function SaveStatusIndicator() {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const state = useSaveState();
  const [shown, setShown] = useState<Shown>("saved");
  useEffect(() => {
    if (state.kind !== "saved") {
      setShown(state.kind);
      return;
    }
    const timer = setTimeout(() => setShown("saved"), SAVED_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [state.kind]);
  const { lastBackupAt, problem } = useBackupStatus();

  const label = {
    saved: t("save.saved"),
    saving: t("save.saving"),
    error: t("save.error"),
    journaled: t("save.journaled"),
  }[shown];
  const Icon = shown === "saved" ? Check : shown === "saving" ? LoaderCircle : AlertTriangle;
  const backup =
    lastBackupAt === null
      ? t("save.noBackup")
      : t("save.lastBackup", {
          date: formatMoment(lastBackupAt, language, formats),
        });
  return (
    <span className={classes.root}>
      {/* role="status" makes screen readers announce changes of the save state. */}
      <span role="status" className={classes.state} data-state={shown}>
        <Icon size={14} aria-hidden />
        {label}
      </span>
      {problem === null ? (
        <span className={classes.backup}>{backup}</span>
      ) : (
        <Tooltip
          label={
            <>
              {t("backups.problem", { message: problem })}
              <br />
              {backup}
            </>
          }
          multiline
          maw={360}
        >
          <UnstyledButton
            className={classes.backupProblem}
            aria-label={t("save.backupFailedDetails", { message: problem })}
            onClick={() => openSettings("backups")}
          >
            <AlertTriangle size={14} aria-hidden />
            {t("save.backupFailed")}
          </UnstyledButton>
        </Tooltip>
      )}
    </span>
  );
}
