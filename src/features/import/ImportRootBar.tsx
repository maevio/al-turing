// The page an import landed below (IO-10, BH-UR-12): its content is the report, and from here the whole
// import goes away again. Into the trash, as all deleting does (docs/DEVELOPMENT.md), so it can come back.
import { Button, Group, Modal, Stack, Text } from "@mantine/core";
import { Undo2 } from "lucide-react";
import { useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import type { PageRecord } from "../workspace/tree";
import { useWorkspace } from "../workspace/WorkspaceProvider";

export function ImportRootBar({ page }: { page: PageRecord }) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const [asking, setAsking] = useState(false);
  if (!page.importRoot) return null;
  return (
    <>
      <Group>
        <Button
          variant="default"
          size="xs"
          leftSection={<Undo2 size={14} />}
          onClick={() => setAsking(true)}
        >
          {t("import.undo")}
        </Button>
      </Group>
      <Modal opened={asking} onClose={() => setAsking(false)} title={t("import.undoTitle")}>
        <Stack>
          <Text size="sm">{t("import.undoText", { count: workspace.subpageCount(page.id) })}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setAsking(false)}>
              {t("import.undoKeep")}
            </Button>
            <Button
              onClick={() => {
                setAsking(false);
                workspace.moveToTrash(page.id);
              }}
            >
              {t("import.undoConfirm")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
