// Taking one file over as page content (docs/IMPORT.md): the file, for a PDF how it is taken over,
// a password if it is locked, then the progress and what could not be taken over. The converters
// (and the PDF library) load only once a file is read, so the dialog costs nothing at the start.
import {
  Button,
  Checkbox,
  FileButton,
  Group,
  Loader,
  Modal,
  PasswordInput,
  Radio,
  Stack,
  Text,
} from "@mantine/core";
import { FileUp } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { formatSize } from "../../ui/format";
import { DOCUMENT_ACCEPT, DocumentError, documentKind } from "./documents/kinds";
import type { DocumentFinding, DocumentResult } from "./documents/readDocument";

type Phase =
  | { kind: "choose" }
  | { kind: "reading"; done: number; total: number }
  | { kind: "inserting" }
  | { kind: "done"; findings: string[] };

export interface DocumentImportDialogProps {
  opened: boolean;
  onClose: () => void;
  /** Puts what was read in place; the dialog waits for it and shows its errors. */
  onRead: (result: DocumentResult, file: File) => Promise<void>;
  /** A line above the file choice, e.g. where the content will land. */
  intro?: ReactNode;
}

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

export function DocumentImportDialog({
  opened,
  onClose,
  onRead,
  intro,
}: DocumentImportDialogProps) {
  const { t, language } = useI18n();
  const [file, setFile] = useState<File | null>(null);
  const [pdfMode, setPdfMode] = useState<"text" | "pages">("text");
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "choose" });
  const running = useRef<AbortController | null>(null);

  // Every opening starts afresh; closing stops a running read (nothing is inserted then).
  useEffect(() => {
    if (!opened) return;
    setFile(null);
    setNeedsPassword(false);
    setPassword("");
    setError(null);
    setPhase({ kind: "choose" });
    return () => running.current?.abort();
  }, [opened]);

  const findingText = (finding: DocumentFinding): string => {
    switch (finding.code) {
      case "scanned":
        return t("documentImport.finding.scanned", { pages: finding.pages.join(", ") });
      case "encrypted":
        return t("documentImport.finding.encrypted", { title: finding.title });
      case "missingPictures":
        return t("documentImport.finding.missingPictures", { count: finding.count });
    }
  };

  const errorText = (failure: unknown): string => {
    if (!(failure instanceof DocumentError))
      return t("documentImport.error.other", { message: messageOf(failure) });
    switch (failure.code) {
      case "password":
        return t("documentImport.passwordNeeded");
      case "wrongPassword":
        return t("documentImport.passwordWrong");
      case "storage":
        return t("documentImport.error.storage", { message: messageOf(failure.cause) });
      default:
        return t(`documentImport.error.${failure.code}`);
    }
  };

  const choose = (chosen: File | null) => {
    if (!chosen) return;
    setFile(chosen);
    setNeedsPassword(false);
    setPassword("");
    setError(documentKind(chosen.name) ? null : t("documentImport.error.unknownType"));
  };

  const start = async () => {
    if (!file) return;
    const controller = new AbortController();
    running.current = controller;
    setError(null);
    setPhase({ kind: "reading", done: 0, total: 0 });
    try {
      const { readDocument } = await import("./documents/readDocument");
      const result = await readDocument(
        file,
        {
          pdfMode,
          keepOriginal,
          password: needsPassword ? password : undefined,
          tagsLine: (tags) => t("documentImport.tags", { tags }),
        },
        {
          signal: controller.signal,
          progress: (done, total) => {
            if (!controller.signal.aborted) setPhase({ kind: "reading", done, total });
          },
        },
      );
      controller.signal.throwIfAborted();
      setPhase({ kind: "inserting" });
      await onRead(result, file);
      const findings = result.findings.map(findingText);
      if (findings.length === 0) onClose();
      else setPhase({ kind: "done", findings });
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (
        failure instanceof DocumentError &&
        (failure.code === "password" || failure.code === "wrongPassword")
      )
        setNeedsPassword(true);
      setError(errorText(failure));
      setPhase({ kind: "choose" });
    } finally {
      if (running.current === controller) running.current = null;
    }
  };

  const busy = phase.kind === "reading" || phase.kind === "inserting";
  const isPdf = file !== null && documentKind(file.name) === "pdf";

  return (
    <Modal
      opened={opened}
      // While the content goes in, it cannot be stopped halfway.
      onClose={() => phase.kind !== "inserting" && onClose()}
      withCloseButton={phase.kind !== "inserting"}
      title={t("documentImport.title")}
      size="lg"
    >
      <Stack gap="md">
        {phase.kind === "choose" && (
          <>
            {intro}
            <Text size="sm" c="var(--bw-text-muted)">
              {t("documentImport.intro")}
            </Text>
            <Group gap="sm">
              <FileButton onChange={choose} accept={DOCUMENT_ACCEPT}>
                {(props) => (
                  <Button {...props} variant="default" leftSection={<FileUp size={14} />}>
                    {t("documentImport.choose")}
                  </Button>
                )}
              </FileButton>
              {file && (
                <Text size="sm" style={{ overflowWrap: "anywhere" }}>
                  {t("documentImport.chosen", {
                    name: file.name,
                    size: formatSize(file.size, language),
                  })}
                </Text>
              )}
            </Group>
            {isPdf && (
              <>
                <Radio.Group
                  label={t("documentImport.pdfMode")}
                  value={pdfMode}
                  onChange={(value) => setPdfMode(value === "pages" ? "pages" : "text")}
                >
                  <Stack gap="xs" mt="xs">
                    <Radio
                      value="text"
                      label={t("documentImport.modeText")}
                      description={t("documentImport.modeTextHint")}
                    />
                    <Radio
                      value="pages"
                      label={t("documentImport.modePages")}
                      description={t("documentImport.modePagesHint")}
                    />
                  </Stack>
                </Radio.Group>
                <Checkbox
                  label={t("documentImport.keepOriginal")}
                  checked={keepOriginal}
                  onChange={(event) => setKeepOriginal(event.currentTarget.checked)}
                />
              </>
            )}
            {needsPassword && (
              <PasswordInput
                label={t("documentImport.password")}
                value={password}
                onChange={(event) => setPassword(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && password) void start();
                }}
                autoFocus
              />
            )}
            {error && (
              <Text role="alert" size="sm" c="var(--bw-danger)">
                {error}
              </Text>
            )}
            <Group justify="flex-end">
              <Button variant="default" onClick={onClose}>
                {t("documentImport.cancel")}
              </Button>
              <Button
                onClick={() => void start()}
                disabled={!file || !documentKind(file.name) || (needsPassword && !password)}
              >
                {t("documentImport.start")}
              </Button>
            </Group>
          </>
        )}
        {busy && (
          <>
            <Group gap="sm" role="status">
              <Loader size="sm" />
              <Text>
                {phase.kind === "inserting"
                  ? t("documentImport.inserting")
                  : phase.total > 0
                    ? t("documentImport.progress", { done: phase.done, total: phase.total })
                    : t("documentImport.reading")}
              </Text>
            </Group>
            {phase.kind === "reading" && (
              <Group justify="flex-end">
                <Button variant="default" onClick={onClose}>
                  {t("documentImport.cancel")}
                </Button>
              </Group>
            )}
          </>
        )}
        {phase.kind === "done" && (
          <>
            <Text role="status">{t("documentImport.doneWithFindings")}</Text>
            <Stack gap={4}>
              {phase.findings.map((finding) => (
                <Text key={finding} size="sm">
                  {finding}
                </Text>
              ))}
            </Stack>
            <Group justify="flex-end">
              <Button onClick={onClose}>{t("documentImport.close")}</Button>
            </Group>
          </>
        )}
      </Stack>
    </Modal>
  );
}
