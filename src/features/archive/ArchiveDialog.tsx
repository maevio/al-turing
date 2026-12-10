// The archive (NAV-27): the archived pages, the latest first, to open or to bring back to the tree.
// Nothing is deleted here; that stays the business of the trash.
import { Button, Group, Modal, Stack, Text } from "@mantine/core";
import { ArchiveRestore } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { formatMoment, useDateFormats } from "../../ui/dateFormat";
import { EmptyState } from "../../ui/EmptyState";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { onOpenArchive } from "./archiveRequest";

export function ArchiveDialog() {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const workspace = useWorkspace();
  const [opened, setOpened] = useState(false);
  useEffect(() => onOpenArchive(() => setOpened(true)), []);
  const close = () => setOpened(false);

  return (
    <Modal opened={opened} onClose={close} title={t("archive.title")} size="lg">
      <Stack gap="sm">
        <Text size="sm" c="var(--bw-text-muted)">
          {t("archive.hint")}
        </Text>
        {workspace.archived.length === 0 && <EmptyState>{t("archive.empty")}</EmptyState>}
        {workspace.archived.map((page) => {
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
                  {t("archive.archivedOn", {
                    date: formatMoment(page.archivedAt ?? 0, language, formats),
                  })}
                  {subpages > 0 ? ` · ${t("archive.subpages", { count: subpages })}` : ""}
                </Text>
              </Stack>
              <Group gap="xs" wrap="nowrap">
                <Button
                  size="compact-sm"
                  variant="subtle"
                  onClick={() => {
                    close();
                    workspace.select(page.id);
                  }}
                >
                  {t("archive.openPage")}
                </Button>
                <Button
                  size="compact-sm"
                  variant="light"
                  leftSection={<ArchiveRestore size={14} />}
                  onClick={() => workspace.unarchive(page.id)}
                >
                  {t("archive.restore")}
                </Button>
              </Group>
            </Group>
          );
        })}
      </Stack>
    </Modal>
  );
}
