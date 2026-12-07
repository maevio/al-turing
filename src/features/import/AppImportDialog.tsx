// Bringing content over from other programs (docs/IMPORT.md §6): each kind of program and the file
// it should give out, with the import that reads that file. Programs are described by their kind,
// not by name (clean room, D-120); the formats are named as they are.
import { Accordion, Button, Group, Modal, Stack, Text } from "@mantine/core";
import { FileUp, Upload } from "lucide-react";
import { useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { DocumentImportDialog } from "./DocumentImportDialog";
import { importAsPages } from "./importAsPages";

/** The kinds of programs, and which of the two imports reads what they give out. */
const SOURCES = [
  { key: "notebooks", file: true, archive: false },
  { key: "workspaces", file: false, archive: true },
  { key: "notes", file: true, archive: false },
  { key: "tasks", file: false, archive: false },
  { key: "markdown", file: true, archive: true },
  { key: "documents", file: true, archive: false },
] as const;

export function AppImportDialog({
  opened,
  onClose,
  onImportArchive,
}: {
  opened: boolean;
  onClose: () => void;
  /** The Markdown archive import (runs in the background with its own status). */
  onImportArchive: () => void;
}) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const [choosingFile, setChoosingFile] = useState(false);

  return (
    <>
      <Modal opened={opened} onClose={onClose} title={t("appImport.title")} size="lg">
        <Stack gap="md">
          <Text size="sm">{t("appImport.intro")}</Text>
          <Accordion variant="contained">
            {SOURCES.map((source) => (
              <Accordion.Item key={source.key} value={source.key}>
                <Accordion.Control>{t(`appImport.${source.key}.title`)}</Accordion.Control>
                <Accordion.Panel>
                  <Stack gap="sm">
                    <Text size="sm">{t(`appImport.${source.key}.steps`)}</Text>
                    {(source.file || source.archive) && (
                      <Group gap="sm">
                        {source.file && (
                          <Button
                            variant="default"
                            size="xs"
                            leftSection={<FileUp size={14} />}
                            onClick={() => setChoosingFile(true)}
                          >
                            {t("appImport.importFile")}
                          </Button>
                        )}
                        {source.archive && (
                          <Button
                            variant="default"
                            size="xs"
                            leftSection={<Upload size={14} />}
                            onClick={() => {
                              onClose();
                              onImportArchive();
                            }}
                          >
                            {t("appImport.importArchive")}
                          </Button>
                        )}
                      </Group>
                    )}
                  </Stack>
                </Accordion.Panel>
              </Accordion.Item>
            ))}
          </Accordion>
        </Stack>
      </Modal>
      <DocumentImportDialog
        opened={choosingFile}
        onClose={() => setChoosingFile(false)}
        intro={<Text size="sm">{t("documentImport.newPage")}</Text>}
        onRead={async (result, file) => {
          onClose();
          await importAsPages(result, workspace, {
            rootTitle: t("import.report.title", { name: file.name }),
            report: t("documentImport.report", { count: result.parts.length, name: file.name }),
          });
        }}
      />
    </>
  );
}
