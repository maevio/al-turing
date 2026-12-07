// Attachments nothing refers to any more (M6-3, D-67): what the last scan found, a scan on request,
// and deleting the ones unused for 90 days – only after an explicit confirmation, since deleting
// cannot be undone. Pages, the trash, versions and kept backups all count as use.
import { Button, Group, Modal, Stack, Text } from "@mantine/core";
import { Search, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  deleteUnusedAttachments,
  type UnusedAttachments as Report,
  scanAttachments,
  unusedAttachments,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { formatMoment, useDateFormats } from "../../ui/dateFormat";
import { formatSize } from "../../ui/format";
import classes from "./settings.module.css";

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

type Activity =
  | { kind: "idle" }
  | { kind: "scanning" }
  | { kind: "confirming" }
  | { kind: "deleting" }
  | { kind: "deleted"; files: number; bytes: number }
  | { kind: "error"; message: string };

export function UnusedAttachments() {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const [report, setReport] = useState<Report | null>(null);
  const [activity, setActivity] = useState<Activity>({ kind: "idle" });

  useEffect(() => {
    let live = true;
    unusedAttachments().then(
      (found) => live && setReport(found),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);

  const size = (bytes: number) => formatSize(bytes, language);
  const when = (ms: number) => formatMoment(ms, language, formats);

  const scan = async () => {
    setActivity({ kind: "scanning" });
    try {
      setReport(await scanAttachments());
      setActivity({ kind: "idle" });
    } catch (error) {
      setActivity({ kind: "error", message: messageOf(error) });
    }
  };

  const remove = async () => {
    setActivity({ kind: "deleting" });
    try {
      const deleted = await deleteUnusedAttachments();
      setActivity({ kind: "deleted", ...deleted });
      setReport(await unusedAttachments());
    } catch (error) {
      setActivity({ kind: "error", message: messageOf(error) });
    }
  };

  const busy = activity.kind === "scanning" || activity.kind === "deleting";
  return (
    <Stack gap="xs" mt="md" role="group" aria-label={t("cleanup.title")}>
      <Text fw={600}>{t("cleanup.title")}</Text>
      <Text size="sm">
        {report && report.due > 0
          ? t("cleanup.due", { count: report.due, size: size(report.dueBytes) })
          : t("cleanup.noneDue")}
      </Text>
      {report && report.waiting > 0 && (
        <Text className={classes.muted}>
          {t("cleanup.waiting", { count: report.waiting, size: size(report.waitingBytes) })}
        </Text>
      )}
      <Text className={classes.muted}>
        {report?.scannedAt
          ? t("cleanup.scannedAt", { time: when(report.scannedAt) })
          : t("cleanup.neverScanned")}
      </Text>
      <Group gap="xs">
        <Button
          variant="default"
          size="xs"
          leftSection={<Search size={14} />}
          loading={activity.kind === "scanning"}
          disabled={busy}
          onClick={() => void scan()}
        >
          {t("cleanup.scan")}
        </Button>
        <Button
          variant="default"
          size="xs"
          leftSection={<Trash2 size={14} />}
          disabled={busy || !report || report.due === 0}
          onClick={() => setActivity({ kind: "confirming" })}
        >
          {t("cleanup.delete")}
        </Button>
      </Group>
      {activity.kind === "deleted" && (
        <Text role="status">
          {t("cleanup.deleted", { count: activity.files, size: size(activity.bytes) })}
        </Text>
      )}
      {activity.kind === "error" && (
        <Text role="alert" c="var(--bw-danger)">
          {t("cleanup.error", { message: activity.message })}
        </Text>
      )}

      <Modal
        opened={activity.kind === "confirming" || activity.kind === "deleting"}
        onClose={() => activity.kind === "confirming" && setActivity({ kind: "idle" })}
        title={t("cleanup.confirmTitle")}
      >
        <Stack gap="sm">
          <Text>
            {t("cleanup.confirmText", {
              count: report?.due ?? 0,
              size: size(report?.dueBytes ?? 0),
            })}
          </Text>
          <Text className={classes.muted}>{t("cleanup.confirmHint")}</Text>
          <Group justify="flex-end">
            <Button
              variant="default"
              disabled={activity.kind === "deleting"}
              onClick={() => setActivity({ kind: "idle" })}
            >
              {t("cleanup.cancel")}
            </Button>
            <Button
              color="var(--bw-danger)"
              loading={activity.kind === "deleting"}
              onClick={() => void remove()}
            >
              {t("cleanup.confirm")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
