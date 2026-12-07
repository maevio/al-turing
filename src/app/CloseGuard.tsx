// Connects the close request of the desktop app with the write queues (BH-SAVE-06).
import { Button, Group, Modal, Stack, Text } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { confirmClose, onCloseRequested, registerCloseGuard, runsInDesktopApp } from "../core/ipc";
import { type CloseDecision, handleCloseRequest } from "../core/persistence/closeGuard";
import { documents } from "../core/ydoc";
import { useI18n } from "../i18n/I18nProvider";

const FLUSH_TIMEOUT_MS = 5_000;

export function CloseGuard() {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  const answer = useRef<((decision: CloseDecision) => void) | null>(null);

  useEffect(() => {
    if (!runsInDesktopApp()) return;
    let busy = false;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void registerCloseGuard();
    void onCloseRequested(() => {
      if (busy) return;
      busy = true;
      void handleCloseRequest({
        flush: () => documents.flushAll(),
        confirmClose,
        timeoutMs: FLUSH_TIMEOUT_MS,
        askUser: () =>
          new Promise<CloseDecision>((resolve) => {
            answer.current = resolve;
            setAsking(true);
          }),
      }).finally(() => {
        busy = false;
      });
    }).then((stop) => {
      // React may clean up before the listener is registered (StrictMode); never leave one behind.
      if (disposed) stop();
      else unlisten = stop;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const decide = (decision: CloseDecision) => {
    setAsking(false);
    answer.current?.(decision);
    answer.current = null;
  };

  return (
    <Modal
      opened={asking}
      onClose={() => decide("cancel")}
      title={t("close.title")}
      closeOnClickOutside={false}
    >
      <Stack>
        <Text>{t("close.text")}</Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={() => decide("cancel")}>
            {t("common.cancel")}
          </Button>
          <Button variant="light" color="red" onClick={() => decide("quit-anyway")}>
            {t("close.quitAnyway")}
          </Button>
          <Button onClick={() => decide("wait")} data-autofocus>
            {t("close.wait")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
