// When another program changed the workspace's database (BH-SAVE-09): the open pages are brought up
// to date, and a notice says what happened – after a replaced file also where the own state is kept
// and why the workspace should not live in a sync folder.
import { Button, Group, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { type OutsideChangeEvent, onOutsideChange } from "../core/ipc";
import { documents } from "../core/ydoc";
import { useI18n } from "../i18n/I18nProvider";
import classes from "./SaveProblemBanner.module.css";

export function OutsideChangeBanner() {
  const { t } = useI18n();
  const [change, setChange] = useState<OutsideChangeEvent | null>(null);

  useEffect(() => {
    let stop: (() => void) | null = null;
    let active = true;
    void onOutsideChange(async (event) => {
      // After a replaced file, saves from just before may have gone into the old file: send
      // everything shown here once more (merging makes it harmless), then take in the rest.
      if (event.kind === "replaced") await documents.resendAll();
      if (event.kind === "written" || event.kind === "replaced") await documents.refreshAll();
      setChange(event);
    }).then((unsubscribe) => {
      if (active) stop = unsubscribe;
      else unsubscribe();
    });
    return () => {
      active = false;
      stop?.();
    };
  }, []);

  if (!change) return null;
  const kind =
    change.kind === "written" ? "recovered" : change.kind === "replaced" ? "journaled" : "error";
  return (
    <section
      className={classes.banner}
      data-kind={kind}
      role="alert"
      aria-label={t("outside.title")}
    >
      <Text fw={600}>{t("outside.title")}</Text>
      {change.kind === "written" && <Text size="sm">{t("outside.written")}</Text>}
      {change.kind === "replaced" && (
        <>
          <Text size="sm">{t("outside.replaced")}</Text>
          <Text size="sm" className={classes.details}>
            {t("outside.ownCopy", { path: change.ownCopy ?? "" })}
          </Text>
          <Text size="sm" className={classes.details}>
            {t("outside.syncHint")}
          </Text>
        </>
      )}
      {change.kind === "replacedAgain" && <Text size="sm">{t("outside.replacedAgain")}</Text>}
      {change.kind === "replacedFailed" && (
        <Text size="sm" className={classes.failed}>
          {t("outside.failed", { message: change.message ?? "" })}
        </Text>
      )}
      <Group>
        <Button size="xs" variant="default" onClick={() => setChange(null)}>
          {t("outside.close")}
        </Button>
      </Group>
    </section>
  );
}
