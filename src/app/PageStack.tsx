// Keeps the pages used most recently mounted (hidden), so that coming back to a page in the same
// session finds its undo history intact (BH-UR-06): editor, document and undo manager stay alive.
// Only the visible page reacts to global keys, scrolling and focus requests.
import { lazy, useRef } from "react";
import { CanvasView } from "../features/canvas";
import { PageView } from "../features/editor/PageView";
import { useWelcome } from "../features/settings/useWelcome";
import { TemplateBar } from "../features/templates/TemplateBar";
import { findPage } from "../features/workspace/tree";
import {
  APP_VIEWS,
  CALCULATOR_VIEW,
  CALENDAR_VIEW,
  ENIGMA_VIEW,
  HOME_VIEW,
  MAIL_VIEW,
  MARKERS_VIEW,
  TEMPLATES_VIEW,
} from "../features/workspace/views";
import { useWorkspace } from "../features/workspace/WorkspaceProvider";
import { HomeView } from "./HomeView";
import { ViewBoundary } from "./ViewBoundary";
import { WelcomeView } from "./WelcomeView";

// Views other than pages and canvases load on first use: they are a good part of the code, and most
// starts never open them. Pages and canvases load their editors lazily themselves.
const CalculatorView = lazy(() =>
  import("../features/calculator/CalculatorView").then((m) => ({ default: m.CalculatorView })),
);
const CalendarView = lazy(() =>
  import("../features/calendar/CalendarView").then((m) => ({ default: m.CalendarView })),
);
const CollectionView = lazy(() =>
  import("../features/collections/CollectionView").then((m) => ({ default: m.CollectionView })),
);
const RecordPage = lazy(() =>
  import("../features/collections/RecordPage").then((m) => ({ default: m.RecordPage })),
);
const EnigmaView = lazy(() =>
  import("../features/enigma/EnigmaView").then((m) => ({ default: m.EnigmaView })),
);
const MailView = lazy(() =>
  import("../features/mail/MailView").then((m) => ({ default: m.MailView })),
);
const MarkersView = lazy(() =>
  import("../features/markers/MarkersView").then((m) => ({ default: m.MarkersView })),
);
const TemplatesView = lazy(() =>
  import("../features/templates/TemplatesView").then((m) => ({ default: m.TemplatesView })),
);

const DEFAULT_KEPT_PAGES = 8;

/** How many pages stay mounted; "ui.keepPages" in localStorage overrides it (tests use 1). */
function keptPages(): number {
  try {
    const value = Number(localStorage.getItem("ui.keepPages"));
    return Number.isInteger(value) && value >= 1 ? value : DEFAULT_KEPT_PAGES;
  } catch {
    return DEFAULT_KEPT_PAGES;
  }
}

export function PageStack() {
  const workspace = useWorkspace();
  const welcome = useWelcome();
  // Mount order stays stable (newest last), so React never moves an editor in the DOM.
  const kept = useRef<string[]>([]);
  const selectedId = workspace.selectedId;
  // Templates open like pages (D-108), though they are not in the tree.
  const templates = new Map(workspace.templates.map((page) => [page.id, page]));
  const visible = (id: string) =>
    workspace.visibleIds.has(id) ||
    workspace.recordIds.has(id) ||
    templates.has(id) ||
    APP_VIEWS.has(id);
  let ids = kept.current.filter(visible);
  if (selectedId && visible(selectedId) && !ids.includes(selectedId)) ids = [...ids, selectedId];
  // The pages of the other tabs stay too (M21-1): switching back finds their undo history.
  const inTabs = new Set(workspace.tabs.flatMap((tab) => (tab.pageId ? [tab.pageId] : [])));
  if (ids.length > keptPages()) {
    // Drop the oldest pages that are neither on screen nor in a tab.
    const excess = ids.length - keptPages();
    const dropped = ids.filter((id) => id !== selectedId && !inTabs.has(id)).slice(0, excess);
    ids = ids.filter((id) => !dropped.includes(id));
  }
  kept.current = ids;

  const pages = ids.map((id) => ({
    id,
    page: findPage(workspace.roots, id) ?? templates.get(id) ?? null,
  }));
  const showsPage = selectedId !== null && ids.includes(selectedId);
  return (
    <>
      {pages.map(({ id, page }) => (
        <div key={id} hidden={id !== selectedId}>
          <ViewBoundary>
            {id === CALENDAR_VIEW ? (
              <CalendarView active={id === selectedId} />
            ) : id === HOME_VIEW ? (
              <HomeView />
            ) : id === MARKERS_VIEW ? (
              <MarkersView active={id === selectedId} />
            ) : id === ENIGMA_VIEW ? (
              <EnigmaView active={id === selectedId} />
            ) : id === TEMPLATES_VIEW ? (
              <TemplatesView />
            ) : id === CALCULATOR_VIEW ? (
              <CalculatorView />
            ) : id === MAIL_VIEW ? (
              <MailView active={id === selectedId} />
            ) : !page ? (
              <RecordPage recordId={id} active={id === selectedId} />
            ) : page.kind === "database" ? (
              <CollectionView page={page} active={id === selectedId} />
            ) : page.kind === "canvas" ? (
              <CanvasView
                page={page}
                active={id === selectedId}
                banner={page.template ? <TemplateBar page={page} /> : null}
              />
            ) : (
              <PageView
                page={page}
                active={id === selectedId}
                banner={page.template ? <TemplateBar page={page} /> : null}
              />
            )}
          </ViewBoundary>
        </div>
      ))}
      {!showsPage && welcome.show && <WelcomeView welcome={welcome} />}
      {/* With no page open, the start page (M18-3). */}
      {!showsPage && !welcome.show && <HomeView />}
    </>
  );
}
