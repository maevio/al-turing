// Requests to put the focus into a page's editor (BH-FOC-01). They outlive one editor (they may
// arrive before the page's editor is mounted, or make it appear in place of the read view, D-88),
// so the last one handled is remembered for the whole session.
import type { FocusRequest } from "../workspace/useNavigation";

const handled = { serial: 0 };

/** Whether the request is for this page and has not been handled yet. */
export function isNewFocusRequest(
  request: FocusRequest | null,
  pageId: string,
): request is FocusRequest {
  return request !== null && request.pageId === pageId && request.serial > handled.serial;
}

export function markFocusHandled(request: FocusRequest): void {
  handled.serial = request.serial;
}

/** Whether the user has put the focus somewhere else since the request: then it lapses. */
export function focusMovedOn(request: FocusRequest): boolean {
  const current = document.activeElement;
  return current !== null && current !== document.body && current !== request.from;
}
