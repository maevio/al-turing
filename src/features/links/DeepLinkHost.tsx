// Opens deep links (NAV-23, D-107) that come in from outside. A link only opens: a page, a record
// or a block in the open workspace; for another workspace it asks before switching. What cannot be
// opened is said in a notice (BH-FOC-09 for a block that is gone).
import { Button, Group, Modal, Stack, Text } from "@mantine/core";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  findWorkspace,
  onDeepLink,
  recordInfo,
  switchWorkspace,
  takeDeepLinks,
  type WorkspaceEntry,
  workspaceInfo,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { showNotice } from "../../ui/notice";
import { switchAndReload } from "../settings/switching";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { type LinkTarget, parseLink, rememberWorkspaceId } from "./deepLink";

/** A link waiting for the switch to its workspace: it survives the reload that follows. */
const PENDING_KEY = "ui.pendingDeepLink";

function takePending(): string | null {
  try {
    const url = globalThis.sessionStorage?.getItem(PENDING_KEY) ?? null;
    globalThis.sessionStorage?.removeItem(PENDING_KEY);
    return url;
  } catch {
    return null;
  }
}

function keepPending(url: string): void {
  try {
    globalThis.sessionStorage?.setItem(PENDING_KEY, url);
  } catch {
    // Without storage the link is not opened after the switch; the workspace opens anyway.
  }
}

export function DeepLinkHost() {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const ready = workspace.status.kind === "ready";
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  /** Links of the open workspace waiting until its page tree is loaded. */
  const [targets, setTargets] = useState<LinkTarget[]>([]);
  const [ask, setAsk] = useState<{ entry: WorkspaceEntry; url: string } | null>(null);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    void workspaceInfo().then((info) => {
      rememberWorkspaceId(info.workspaceId);
      setWorkspaceId(info.workspaceId);
    });
  }, []);

  const handle = useCallback(
    async (url: string, current: string) => {
      const target = parseLink(url);
      if (!target) return showNotice(t("links.invalid"));
      if (target.workspaceId === current) {
        setTargets((waiting) => [...waiting, target]);
        return;
      }
      const entry = await findWorkspace(target.workspaceId).catch(() => null);
      if (!entry) return showNotice(t("links.workspaceUnknown"));
      setAsk({ entry, url });
    },
    [t],
  );

  // Links that came before (the app was started by one, or a switch for one), then new ones.
  const started = useRef(false);
  useEffect(() => {
    if (!workspaceId) return;
    const take = () =>
      takeDeepLinks().then(
        (urls) => {
          for (const url of urls) void handle(url, workspaceId);
        },
        () => {},
      );
    if (!started.current) {
      started.current = true;
      const pending = takePending();
      if (pending) void handle(pending, workspaceId);
      void take();
    }
    let stop: (() => void) | null = null;
    let live = true;
    void onDeepLink(() => void take()).then((unlisten) => {
      if (live) stop = unlisten;
      else unlisten();
    });
    return () => {
      live = false;
      stop?.();
    };
  }, [workspaceId, handle]);

  // Opened once the page tree is there: a page of the tree, or a record of a collection.
  const { pages, trash, visibleIds, select, requestEditorFocus } = workspace;
  useEffect(() => {
    if (!ready || targets.length === 0) return;
    const [target, ...rest] = targets;
    setTargets(rest);
    if (!target) return;
    const open = () => {
      select(target.pageId);
      if (target.blockId) requestEditorFocus(target.pageId, { blockId: target.blockId });
    };
    // The page map holds pages in the trash too: those are named, not opened.
    if (
      trash.some((page) => page.id === target.pageId) ||
      (pages.has(target.pageId) && !visibleIds.has(target.pageId))
    ) {
      return showNotice(t("links.pageInTrash"));
    }
    if (pages.has(target.pageId)) return open();
    void recordInfo(target.pageId).then(
      (record) => {
        if (record && record.trashedAt === null) open();
        else showNotice(record ? t("links.pageInTrash") : t("links.pageMissing"));
      },
      () => showNotice(t("links.pageMissing")),
    );
  }, [ready, targets, pages, trash, visibleIds, select, requestEditorFocus, t]);

  const switchTo = () => {
    if (!ask) return;
    keepPending(ask.url);
    setSwitching(true);
    void switchAndReload(
      () => switchWorkspace(ask.entry.path),
      (status) => {
        if (status.kind === "error") {
          takePending();
          setSwitching(false);
          setAsk(null);
          showNotice(status.message);
        }
      },
    );
  };

  return (
    <Modal opened={ask !== null} onClose={() => setAsk(null)} title={t("links.switchTitle")}>
      <Stack gap="sm">
        <Text>{t("links.switchText", { name: ask?.entry.name ?? "" })}</Text>
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={() => setAsk(null)}>
            {t("common.cancel")}
          </Button>
          <Button onClick={switchTo} loading={switching}>
            {t("links.switch")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
