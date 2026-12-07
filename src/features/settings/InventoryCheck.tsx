// Checking the whole workspace on request (OFF-06, D-128): the database in full and every
// attachment against its checksum. Only a report – repairing stays the user's decision (an older
// state from the backups), so nothing here changes data.
import { Button, Group, List, Stack, Text } from "@mantine/core";
import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { checkInventory, type InventoryProblem, type InventoryReport } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { formatMoment, useDateFormats } from "../../ui/dateFormat";
import { formatSize } from "../../ui/format";
import classes from "./settings.module.css";

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

type State =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "done"; report: InventoryReport }
  | { kind: "error"; message: string };

export function InventoryCheck() {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const [state, setState] = useState<State>({ kind: "idle" });

  const run = async () => {
    setState({ kind: "checking" });
    try {
      setState({ kind: "done", report: await checkInventory() });
    } catch (error) {
      setState({ kind: "error", message: messageOf(error) });
    }
  };

  const when = (ms: number) => formatMoment(ms, language, formats);
  const line = (problem: InventoryProblem) => {
    const name = problem.name || t("inventory.unnamed");
    const pages = problem.pages.map((page) => page.title || t("editor.titlePlaceholder"));
    return pages.length
      ? t("inventory.usedOn", { name, pages: pages.join(", ") })
      : t("inventory.usedNowhere", { name });
  };
  const problems = (label: "inventory.damaged" | "inventory.missing", list: InventoryProblem[]) =>
    list.length > 0 && (
      <Stack gap={4}>
        <Text size="sm" fw={600}>
          {t(label, { count: list.length })}
        </Text>
        <List size="sm" spacing={2}>
          {list.map((problem) => (
            <List.Item key={problem.hash}>{line(problem)}</List.Item>
          ))}
        </List>
      </Stack>
    );

  const report = state.kind === "done" ? state.report : null;
  const sound =
    report &&
    report.databaseProblems.length === 0 &&
    report.missing.length === 0 &&
    report.damaged.length === 0;
  return (
    <Stack gap="xs" mt="md" role="group" aria-label={t("inventory.title")}>
      <Text fw={600}>{t("inventory.title")}</Text>
      <Text className={classes.muted}>{t("inventory.hint")}</Text>
      <Group gap="xs">
        <Button
          variant="default"
          size="xs"
          leftSection={<ShieldCheck size={14} />}
          loading={state.kind === "checking"}
          onClick={() => void run()}
        >
          {t("inventory.run")}
        </Button>
      </Group>
      {report && sound && (
        <Text size="sm" role="status">
          {t("inventory.sound", {
            count: report.attachmentsChecked,
            size: formatSize(report.attachmentBytes, language),
          })}
        </Text>
      )}
      {report && !sound && (
        <Stack gap="xs" role="alert" className={classes.warning}>
          {report.databaseProblems.length > 0 && (
            <Stack gap={4}>
              <Text size="sm" fw={600}>
                {t("inventory.database")}
              </Text>
              <Text size="xs" className={`${classes.path} ${classes.lines}`}>
                {report.databaseProblems.join("\n")}
              </Text>
            </Stack>
          )}
          {problems("inventory.damaged", report.damaged)}
          {problems("inventory.missing", report.missing)}
          <Text size="sm">
            {report.databaseProblems.length > 0
              ? t("inventory.databaseAdvice")
              : t("inventory.attachmentAdvice")}
          </Text>
        </Stack>
      )}
      {report && (
        <Text className={classes.muted}>
          {t("inventory.checkedAt", { time: when(report.checkedAt) })}
        </Text>
      )}
      {state.kind === "error" && (
        <Text role="alert" c="var(--bw-danger)">
          {t("inventory.error", { message: state.message })}
        </Text>
      )}
    </Stack>
  );
}
