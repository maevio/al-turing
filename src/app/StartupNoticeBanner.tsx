// What the start did that the user must know about (BH-SAVE-07, DS-T06): a damaged or missing
// database replaced by a backup, saves taken over from the emergency journal. The integrity check
// runs in the background after the start (D-63); if it finds damage, the core reopens the
// workspace from the newest backup and the window reloads to show that state and this notice.
import { Button, Group, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import {
  type IntegrityEvent,
  onIntegrity,
  type StartupNotice,
  takeStartupNotice,
} from "../core/ipc";
import { documents } from "../core/ydoc";
import { useI18n } from "../i18n/I18nProvider";
import { formatMoment, useDateFormats } from "../ui/dateFormat";
import classes from "./SaveProblemBanner.module.css";

/** Saves pending at that moment go to the journal at once; never wait longer than this. */
const FLUSH_TIMEOUT_MS = 5_000;

function flushed(): Promise<void> {
  return Promise.race([
    documents.flushAll().catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, FLUSH_TIMEOUT_MS)),
  ]);
}

export function StartupNoticeBanner() {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const [notice, setNotice] = useState<StartupNotice | null>(null);
  const [event, setEvent] = useState<IntegrityEvent | null>(null);

  useEffect(() => {
    let active = true;
    takeStartupNotice().then(
      (found) => active && setNotice(found),
      () => undefined,
    );
    let stop: (() => void) | null = null;
    void onIntegrity(async (next) => {
      setEvent(next);
      if (next.kind === "recovered") {
        await flushed();
        window.location.reload();
      }
    }).then((unsubscribe) => {
      if (active) stop = unsubscribe;
      else unsubscribe();
    });
    return () => {
      active = false;
      stop?.();
    };
  }, []);

  const formatTime = (ms: number) => formatMoment(ms, language, formats);

  if (event) {
    const failed = event.kind === "failed";
    return (
      <section
        className={classes.banner}
        data-kind={failed ? "error" : "journaled"}
        role="alert"
        aria-label={t("integrity.title")}
      >
        <Text fw={600}>{t("integrity.title")}</Text>
        <Text size="sm" className={failed ? classes.failed : undefined}>
          {failed
            ? t("integrity.failed", { message: event.message ?? "" })
            : t("integrity.reloading")}
        </Text>
      </section>
    );
  }
  if (!notice) return null;
  const damaged = notice.damagedFiles !== null;
  const restoredAt = notice.restoredBackupAt;
  return (
    <section
      className={classes.banner}
      data-kind={damaged || notice.databaseWasMissing ? "journaled" : "recovered"}
      role="alert"
      aria-label={t("startup.title")}
    >
      <Text fw={600}>{t("startup.title")}</Text>
      {damaged && (
        <Text size="sm">
          {restoredAt === null
            ? t("startup.damagedNoBackup")
            : t("startup.damaged", { time: formatTime(restoredAt) })}
        </Text>
      )}
      {notice.databaseWasMissing && restoredAt !== null && (
        <Text size="sm">{t("startup.missing", { time: formatTime(restoredAt) })}</Text>
      )}
      {notice.replayedChanges > 0 && (
        <Text size="sm">{t("startup.replayed", { count: notice.replayedChanges })}</Text>
      )}
      {notice.replayProblem && (
        <Text size="sm" className={classes.failed}>
          {t("startup.replayProblem", { message: notice.replayProblem })}
        </Text>
      )}
      {notice.salvagedPages > 0 && (
        <Text size="sm">{t("startup.salvaged", { count: notice.salvagedPages })}</Text>
      )}
      {notice.unreadablePages > 0 && (
        <Text size="sm" className={classes.failed}>
          {t("startup.unreadable", { count: notice.unreadablePages })}
          {notice.unreadableTitles.length > 0 &&
            ` ${t("startup.unreadableTitles", {
              titles: notice.unreadableTitles
                .map((title) => t("startup.quotedTitle", { title: title || t("sidebar.untitled") }))
                .join(", "),
            })}`}
        </Text>
      )}
      {notice.treeUnreadable && (
        <Text size="sm" className={classes.failed}>
          {t("startup.treeUnreadable")}
        </Text>
      )}
      {notice.salvageProblem && (
        <Text size="sm" className={classes.failed}>
          {t("startup.salvageProblem", { message: notice.salvageProblem })}
        </Text>
      )}
      {damaged && (
        <Text size="sm" className={classes.details}>
          {t("startup.damagedFiles", { path: notice.damagedFiles ?? "" })}
        </Text>
      )}
      <Group>
        <Button size="xs" variant="default" onClick={() => setNotice(null)}>
          {t("startup.close")}
        </Button>
      </Group>
    </section>
  );
}
