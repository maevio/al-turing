// Export and import (IO-15 lossless archive, IO-11 Markdown, IO-13 HTML): the actions with their
// status dialog, used by the settings and by the export entries in each page's menu.
import { Button, Group, Loader, Modal, Stack, Text } from "@mantine/core";
import { type ReactNode, useState } from "react";
import { PRODUCT_FILE_NAME, PRODUCT_NAME } from "../../app/product";
import {
  type ExportResult,
  exportHtml,
  exportMarkdown,
  exportWorkspace,
  importWorkspace,
  workspaceInfo,
} from "../../core/ipc";
import { documents } from "../../core/ydoc";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import { formatSize } from "../../ui/format";
import { runImport } from "../import/importJob";
import { importLabels } from "../import/labels";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { localDate } from "./format";

type Status =
  | { kind: "idle" }
  | { kind: "busy"; text: string }
  | { kind: "done"; text: string; detail?: string }
  | { kind: "error"; text: string };

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

/** Only a suggestion for the save dialog; the core cleans it again. */
const fileNameOf = (title: string) => title.replace(/[/\\:*?"<>|]/g, "-").trim();

export interface DataActions {
  exportAll: () => Promise<void>;
  /** Markdown of the whole workspace, or of one page with its sub-pages. */
  exportMarkdown: (pageId?: string) => Promise<void>;
  /** HTML pages to read in a browser (D-147): the whole workspace, or one page with its sub-pages. */
  exportHtml: (pageId?: string) => Promise<void>;
  importArchive: () => Promise<void>;
  /** Runs on in the background: the status bar shows it. */
  importMarkdown: () => Promise<void>;
  /** The status dialog; render it once. */
  dialog: ReactNode;
}

export function useDataActions(): DataActions {
  const { t, language } = useI18n();
  const workspace = useWorkspace();
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  /** Writes everything typed so far, runs the export and shows what it wrote. */
  const runExport = async (
    run: () => Promise<ExportResult | null>,
    doneKey: MessageKey,
  ): Promise<void> => {
    setStatus({ kind: "busy", text: t("data.exporting") });
    try {
      await documents.flushAll();
      const result = await run();
      if (!result) return setStatus({ kind: "idle" });
      setStatus({
        kind: "done",
        text: t(doneKey, {
          pages: result.pages,
          attachments: result.attachments,
          size: formatSize(result.bytes, language),
        }),
        detail: result.path,
      });
    } catch (error) {
      setStatus({ kind: "error", text: t("data.exportError", { message: messageOf(error) }) });
    }
  };

  const today = localDate(new Date());

  const exportAll = () =>
    runExport(
      () => exportWorkspace(t("data.exportFileName", { name: PRODUCT_FILE_NAME, date: today })),
      "data.exported",
    );

  const markdown = (pageId?: string) => {
    const title = pageId ? workspace.pages.get(pageId)?.title || t("sidebar.untitled") : null;
    const name = t("data.markdownFileName", {
      name: title ? fileNameOf(title) : PRODUCT_FILE_NAME,
      date: today,
    });
    return runExport(
      () =>
        exportMarkdown({
          suggestedName: name,
          root: pageId ?? null,
          untitled: t("sidebar.untitled"),
          attachmentsFolder: t("data.attachmentsFolder"),
          collectionHeaders: {
            title: t("collection.title"),
            created: t("collection.created"),
            changed: t("collection.changed"),
          },
          doneTag: t("markers.doneTag"),
        }),
      "data.exportedMarkdown",
    );
  };

  const html = (pageId?: string) => {
    const title = pageId ? workspace.pages.get(pageId)?.title || t("sidebar.untitled") : null;
    const name = t("data.htmlFileName", {
      name: title ? fileNameOf(title) : PRODUCT_FILE_NAME,
      date: today,
    });
    return runExport(
      () =>
        exportHtml({
          suggestedName: name,
          root: pageId ?? null,
          untitled: t("sidebar.untitled"),
          attachmentsFolder: t("data.attachmentsFolder"),
          collectionHeaders: {
            title: t("collection.title"),
            created: t("collection.created"),
            changed: t("collection.changed"),
          },
          doneTag: t("markers.doneTag"),
          language,
          title: title ?? workspace.name ?? PRODUCT_NAME,
          overview: t("data.htmlOverview"),
          subpages: t("data.htmlSubpages"),
        }),
      "data.exportedHtml",
    );
  };

  const importArchive = async () => {
    // Importing never mixes with existing pages (the core refuses as well).
    if (workspace.pages.size > 0) {
      return setStatus({ kind: "error", text: t("data.importNeedsEmpty") });
    }
    setStatus({ kind: "busy", text: t("data.importing") });
    try {
      await documents.flushAll();
      const result = await importWorkspace();
      if (!result) return setStatus({ kind: "idle" });
      // The core added the pages to the tree; show them without reloading the app.
      await documents.refresh((await workspaceInfo()).workspaceDocId);
      setStatus({
        kind: "done",
        text: t("data.imported", { pages: result.pages, attachments: result.attachments }),
      });
    } catch (error) {
      setStatus({ kind: "error", text: t("data.importError", { message: messageOf(error) }) });
    }
  };

  const importMarkdown = () => runImport(importLabels(t));

  const close = () => setStatus({ kind: "idle" });
  const dialog = (
    <Modal
      opened={status.kind !== "idle"}
      onClose={() => status.kind !== "busy" && close()}
      withCloseButton={status.kind !== "busy"}
      title={t("data.title")}
    >
      <Stack gap="sm">
        {status.kind === "busy" && (
          <Group gap="sm">
            <Loader size="sm" />
            <Text>{status.text}</Text>
          </Group>
        )}
        {status.kind === "done" && (
          <>
            <Text role="status">{status.text}</Text>
            {status.detail && (
              <Text size="sm" c="var(--bw-text-muted)" style={{ overflowWrap: "anywhere" }}>
                {status.detail}
              </Text>
            )}
          </>
        )}
        {status.kind === "error" && (
          <Text role="alert" c="var(--bw-danger)">
            {status.text}
          </Text>
        )}
        {status.kind !== "busy" && (
          <Group justify="flex-end">
            <Button onClick={close}>{t("data.close")}</Button>
          </Group>
        )}
      </Stack>
    </Modal>
  );

  return {
    exportAll,
    exportMarkdown: markdown,
    exportHtml: html,
    importArchive,
    importMarkdown,
    dialog,
  };
}
