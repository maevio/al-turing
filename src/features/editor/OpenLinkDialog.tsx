// Confirmation before a link leaves the app (ARCHITECTURE §8): the user sees the full address.
import { Button, Code, Group, Modal, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { openExternal } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";

export function OpenLinkDialog({ url, onClose }: { url: string | null; onClose: () => void }) {
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setError(null);
    onClose();
  };
  const open = async () => {
    if (!url) return;
    try {
      await openExternal(url);
      close();
    } catch (failure) {
      const message = (failure as { message?: unknown } | null)?.message;
      setError(t("link.openError", { message: String(message ?? failure) }));
    }
  };
  return (
    <Modal
      opened={url !== null}
      onClose={close}
      title={t("link.openTitle")}
      // Keys stay with the dialog: React passes them on through the portal, and Escape would also
      // close a side view the dialog was opened from (a record's page in the peek).
      onKeyDown={(event) => event.stopPropagation()}
    >
      <Stack gap="sm">
        <Text size="sm">{t("link.openText")}</Text>
        <Code block>{url}</Code>
        {error && (
          <Text size="sm" c="var(--bw-danger)" role="alert">
            {error}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button onClick={() => void open()} data-autofocus>
            {t("link.open")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
