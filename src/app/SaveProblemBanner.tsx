// Persistent notice when saving fails or only reaches the emergency journal (BH-SAVE-05): names
// cause and remedy, never disappears by itself, can be closed only once saving works again, and
// offers to save all open pages to a file the user chooses.
import { Button, Group, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { saveRescueFile } from "../core/ipc";
import type { SaveState } from "../core/persistence";
import { documents } from "../core/ydoc";
import { useWorkspace } from "../features/workspace/WorkspaceProvider";
import { useI18n } from "../i18n/I18nProvider";
import type { MessageKey } from "../i18n/messages";
import { formatMomentLong } from "../ui/dateFormat";
import { PRODUCT_FILE_NAME, PRODUCT_NAME } from "./product";
import classes from "./SaveProblemBanner.module.css";
import { useSaveState } from "./useSaveState";

type Problem = Extract<SaveState, { kind: "error" | "journaled" }>;

const EXPLANATIONS: Record<string, { cause: MessageKey; remedy: MessageKey }> = {
  diskFull: { cause: "saveProblem.cause.diskFull", remedy: "saveProblem.remedy.diskFull" },
  permissionDenied: {
    cause: "saveProblem.cause.permissionDenied",
    remedy: "saveProblem.remedy.permissionDenied",
  },
  locked: { cause: "saveProblem.cause.locked", remedy: "saveProblem.remedy.locked" },
  damaged: { cause: "saveProblem.cause.damaged", remedy: "saveProblem.remedy.damaged" },
  other: { cause: "saveProblem.cause.other", remedy: "saveProblem.remedy.other" },
};

/** Local date and time without characters that file systems reject. */
function fileStamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}-${pad(date.getMinutes())}`;
}

type RescueResult = { kind: "saved"; path: string } | { kind: "failed"; message: string } | null;

export function SaveProblemBanner() {
  const { t, language } = useI18n();
  const workspace = useWorkspace();
  const state = useSaveState();
  const [problem, setProblem] = useState<Problem | null>(null);
  const [rescue, setRescue] = useState<RescueResult>(null);

  useEffect(() => {
    if (state.kind === "error" || state.kind === "journaled") setProblem(state);
  }, [state]);

  if (!problem) return null;
  const ongoing = state.kind === "error" || state.kind === "journaled";
  const explanation = EXPLANATIONS[problem.errorKind] ?? EXPLANATIONS.other;

  const saveToFile = async () => {
    try {
      const now = new Date();
      const open = await documents.openDocuments();
      const { rescueMarkdown } = await import("../features/editor/rescue");
      const contents = rescueMarkdown(
        open.map(({ docId, doc }) => {
          const page = workspace.pages.get(docId);
          const title = page ? page.title || t("editor.titlePlaceholder") : t("rescue.pageTree");
          return { docId, doc, title };
        }),
        {
          heading: t("rescue.heading", { product: PRODUCT_NAME }),
          created: t("rescue.created", {
            date: formatMomentLong(now, language),
          }),
          hint: t("rescue.hint"),
        },
      );
      const name = t("rescue.fileName", { product: PRODUCT_FILE_NAME, date: fileStamp(now) });
      const path = await saveRescueFile(name, contents);
      if (path) setRescue({ kind: "saved", path });
    } catch (error) {
      const message = String((error as { message?: unknown } | null)?.message ?? error);
      setRescue({ kind: "failed", message });
    }
  };

  return (
    <div className={classes.banner} role="alert" data-kind={ongoing ? problem.kind : "recovered"}>
      <Text fw={600}>
        {problem.kind === "error" ? t("saveProblem.titleError") : t("saveProblem.titleJournaled")}
      </Text>
      <Text size="sm">
        {!ongoing
          ? t("saveProblem.recovered")
          : problem.kind === "error"
            ? t("saveProblem.errorText")
            : t("saveProblem.journaledText")}
      </Text>
      {explanation && (
        <>
          <Text size="sm">{t("saveProblem.cause", { cause: t(explanation.cause) })}</Text>
          <Text size="sm">{t("saveProblem.remedy", { remedy: t(explanation.remedy) })}</Text>
        </>
      )}
      <Text size="xs" className={classes.details}>
        {t("saveProblem.details", { message: problem.message })}
      </Text>
      <Group gap="sm">
        <Button size="xs" onClick={() => void saveToFile()}>
          {t("saveProblem.rescue")}
        </Button>
        {!ongoing && (
          <Button
            size="xs"
            variant="default"
            onClick={() => {
              setProblem(null);
              setRescue(null);
            }}
          >
            {t("saveProblem.dismiss")}
          </Button>
        )}
      </Group>
      {rescue?.kind === "saved" && (
        <Text size="sm">{t("saveProblem.rescued", { path: rescue.path })}</Text>
      )}
      {rescue?.kind === "failed" && (
        <Text size="sm" className={classes.failed}>
          {t("saveProblem.rescueFailed", { message: rescue.message })}
        </Text>
      )}
    </div>
  );
}
