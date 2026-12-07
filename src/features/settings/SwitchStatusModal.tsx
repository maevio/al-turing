// While the workspace or the profile changes: a short wait, or why it failed – the previous one then
// stays open (NAV-25, D-136).
import { Button, Group, Loader, Modal, Stack, Text } from "@mantine/core";
import { useI18n } from "../../i18n/I18nProvider";
import type { SwitchStatus } from "./switching";

const TEXTS = {
  workspace: {
    title: "workspaces.errorTitle",
    busy: "workspaces.switching",
    error: "workspaces.error",
  },
  profile: { title: "profiles.label", busy: "profiles.switching", error: "profiles.error" },
} as const;

export function SwitchStatusModal({
  status,
  what,
  onClose,
}: {
  status: SwitchStatus;
  what: keyof typeof TEXTS;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const texts = TEXTS[what];
  return (
    <Modal
      opened={status.kind !== "idle"}
      onClose={() => status.kind === "error" && onClose()}
      withCloseButton={status.kind === "error"}
      title={t(texts.title)}
    >
      {status.kind === "busy" && (
        <Group gap="sm">
          <Loader size="sm" />
          <Text>{t(texts.busy)}</Text>
        </Group>
      )}
      {status.kind === "error" && (
        <Stack gap="sm">
          <Text role="alert" c="var(--bw-danger)">
            {t(texts.error, { message: status.message })}
          </Text>
          <Group justify="flex-end">
            <Button onClick={onClose}>{t("workspaces.close")}</Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
