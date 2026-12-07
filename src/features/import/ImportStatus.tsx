// How far an import is, in the status bar: it stays in reach wherever one works meanwhile (BH-BIG-10).
import { Button, Group, Loader, Text } from "@mantine/core";
import { useI18n } from "../../i18n/I18nProvider";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { dismissImport, stopImport, useImportJob } from "./importJob";

export function ImportStatus() {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const job = useImportJob();
  if (job.kind === "idle") return null;
  const dismiss = (
    <Button variant="subtle" size="compact-xs" onClick={dismissImport}>
      {t("import.dismiss")}
    </Button>
  );
  if (job.kind === "running") {
    const { progress, cancelling } = job;
    const storing = progress?.phase === "storing";
    return (
      <Group gap="xs" wrap="nowrap" role="status" aria-label={t("import.statusLabel")}>
        <Loader size="xs" />
        <Text size="xs">
          {cancelling
            ? t("import.cancelling")
            : storing
              ? t("import.storing")
              : progress
                ? t("import.reading", { done: progress.done, total: progress.total })
                : t("import.starting")}
        </Text>
        {/* While the file is being chosen there is nothing to stop yet: the dialog has its own way out. */}
        {progress && !cancelling && !storing && (
          <Button variant="subtle" size="compact-xs" onClick={stopImport}>
            {t("import.cancel")}
          </Button>
        )}
      </Group>
    );
  }
  return (
    <Group
      gap="xs"
      wrap="nowrap"
      role={job.kind === "failed" ? "alert" : "status"}
      aria-label={t("import.statusLabel")}
    >
      <Text size="xs" c={job.kind === "failed" ? "var(--bw-danger)" : undefined}>
        {job.kind === "done"
          ? t("import.done", { pages: job.result.pages, findings: job.result.findings.length })
          : job.kind === "cancelled"
            ? t("import.cancelled")
            : t("import.failed", { message: job.message })}
      </Text>
      {/* Not by itself: one may be in the middle of a sentence on another page. */}
      {job.kind === "done" && (
        <Button
          variant="subtle"
          size="compact-xs"
          onClick={() => {
            workspace.select(job.result.rootId);
            dismissImport();
          }}
        >
          {t("import.open")}
        </Button>
      )}
      {dismiss}
    </Group>
  );
}
