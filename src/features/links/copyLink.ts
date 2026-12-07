// "Link kopieren" (NAV-23, D-107): a deep link to a page, a record or a block into the clipboard,
// with a short notice whether it worked.
import type { MessageKey } from "../../i18n/messages";
import { showNotice } from "../../ui/notice";
import { buildLink, copyText, currentWorkspaceId } from "./deepLink";

export function copyLinkTo(
  pageId: string,
  blockId: string | null,
  t: (key: MessageKey) => string,
): void {
  const workspaceId = currentWorkspaceId();
  if (!workspaceId) {
    showNotice(t("links.copyFailed"));
    return;
  }
  void copyText(buildLink({ workspaceId, pageId, blockId })).then(
    () => showNotice(blockId ? t("links.copiedBlock") : t("links.copied")),
    () => showNotice(t("links.copyFailed")),
  );
}
