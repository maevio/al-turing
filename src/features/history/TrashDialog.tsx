// Trash (OFF-04, NAV-15): restore to the old place or delete permanently after confirmation.
import { Button, Group, Modal, Stack, Text } from "@mantine/core";
import { RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { deleteRecordsForever, type RecordRow, trashedRecords, trashRecords } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { formatMoment, useDateFormats } from "../../ui/dateFormat";
import { EmptyState } from "../../ui/EmptyState";
import { announceRecordsChanged } from "../collections/recordEvents";
import type { PageRecord } from "../workspace/tree";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { DEFAULT_RETENTION_DAYS, expiredPages, retentionDays } from "./trashRules";

type Pending =
  | { kind: "one"; page: PageRecord }
  | { kind: "expired"; pages: PageRecord[] }
  | { kind: "record"; record: RecordRow };

const RECORDS_SHOWN = 200;

export function TrashDialog({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const workspace = useWorkspace();
  const [pending, setPending] = useState<Pending | null>(null);
  const days = retentionDays(DEFAULT_RETENTION_DAYS);
  const expired = expiredPages(workspace.trash, Date.now(), days);
  // Records in the trash of their collections, with the collection as their place. Those of a
  // collection that is itself in the trash stay hidden: they come back with it.
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const showFailure = (failure: unknown) =>
    setError(String((failure as { message?: unknown })?.message ?? failure));
  const reloadRecords = () => {
    announceRecordsChanged();
    return trashedRecords(RECORDS_SHOWN).then((rows) => {
      setRecords(rows.filter((row) => workspace.visibleIds.has(row.collectionId)));
    }, showFailure);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked again whenever it opens.
  useEffect(() => {
    if (opened) void reloadRecords();
  }, [opened]);
  const formatDate = (ms: number) => formatMoment(ms, language, formats);

  const confirm = () => {
    if (!pending) return;
    if (pending.kind === "record") {
      const record = pending.record;
      void deleteRecordsForever([record.id]).then(() => {
        // A record template's schedule goes with it (D-112).
        if (record.template) workspace.removeSchedule(record.id);
        return reloadRecords();
      }, showFailure);
      setPending(null);
      return;
    }
    const pages = pending.kind === "one" ? [pending.page] : pending.pages;
    for (const page of pages) workspace.deleteForever(page.id);
    setPending(null);
  };

  return (
    <>
      <Modal
        opened={opened && pending === null}
        onClose={onClose}
        title={t("trash.title")}
        size="lg"
      >
        <Stack gap="sm">
          <Text size="sm" c="var(--bw-text-muted)">
            {t("trash.retentionHint", { days })}
          </Text>
          {workspace.trash.length === 0 && records.length === 0 && (
            <EmptyState>{t("trash.empty")}</EmptyState>
          )}
          {workspace.trash.map((page) => {
            const title = page.title || t("sidebar.untitled");
            const subpages = workspace.subpageCount(page.id);
            return (
              <Group
                key={page.id}
                justify="space-between"
                wrap="nowrap"
                aria-label={title}
                role="group"
              >
                <Stack gap={0}>
                  <Text fw={600}>{title}</Text>
                  <Text size="xs" c="var(--bw-text-muted)">
                    {t("trash.deletedOn", { date: formatDate(page.trashedAt ?? 0) })}
                    {subpages > 0 ? ` · ${t("trash.subpages", { count: subpages })}` : ""}
                    {page.template ? ` · ${t("templates.badge")}` : ""}
                  </Text>
                </Stack>
                <Group gap="xs" wrap="nowrap">
                  <Button
                    size="compact-sm"
                    variant="light"
                    leftSection={<RotateCcw size={14} />}
                    onClick={() => workspace.restore(page.id)}
                  >
                    {t("trash.restore")}
                  </Button>
                  <Button
                    size="compact-sm"
                    variant="subtle"
                    color="red"
                    leftSection={<Trash2 size={14} />}
                    onClick={() => setPending({ kind: "one", page })}
                  >
                    {t("trash.deleteForever")}
                  </Button>
                </Group>
              </Group>
            );
          })}
          {records.map((record) => {
            const title = record.title || t("sidebar.untitled");
            return (
              <Group
                key={record.id}
                justify="space-between"
                wrap="nowrap"
                aria-label={title}
                role="group"
              >
                <Stack gap={0}>
                  <Text fw={600}>{title}</Text>
                  <Text size="xs" c="var(--bw-text-muted)">
                    {t("trash.fromCollection", {
                      name:
                        workspace.pages.get(record.collectionId)?.title || t("sidebar.untitled"),
                      date: formatDate(record.trashedAt ?? 0),
                    })}
                    {record.template ? ` · ${t("templates.badge")}` : ""}
                  </Text>
                </Stack>
                <Group gap="xs" wrap="nowrap">
                  <Button
                    size="compact-sm"
                    variant="light"
                    leftSection={<RotateCcw size={14} />}
                    onClick={() =>
                      void trashRecords([record.id], false).then(reloadRecords, showFailure)
                    }
                  >
                    {t("trash.restore")}
                  </Button>
                  <Button
                    size="compact-sm"
                    variant="subtle"
                    color="red"
                    leftSection={<Trash2 size={14} />}
                    onClick={() => setPending({ kind: "record", record })}
                  >
                    {t("trash.deleteForever")}
                  </Button>
                </Group>
              </Group>
            );
          })}
          {error && (
            <Text role="alert" size="sm" c="var(--bw-danger)">
              {error}
            </Text>
          )}
          {expired.length > 0 && (
            <Button
              variant="subtle"
              color="red"
              onClick={() => setPending({ kind: "expired", pages: expired })}
            >
              {t("trash.deleteExpired", { count: expired.length })}
            </Button>
          )}
        </Stack>
      </Modal>
      <Modal
        opened={pending !== null}
        onClose={() => setPending(null)}
        title={t("trash.confirmTitle")}
      >
        <Stack>
          <Text>
            {pending?.kind === "one"
              ? t("trash.confirmOne", { title: pending.page.title || t("sidebar.untitled") })
              : pending?.kind === "record"
                ? t("trash.confirmOne", { title: pending.record.title || t("sidebar.untitled") })
                : t("trash.confirmExpired", {
                    count: pending?.kind === "expired" ? pending.pages.length : 0,
                    days,
                  })}
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setPending(null)} data-autofocus>
              {t("common.cancel")}
            </Button>
            <Button color="red" onClick={confirm}>
              {t("trash.confirmButton")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
