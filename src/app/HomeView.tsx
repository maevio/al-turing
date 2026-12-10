// The start page (M18-3, D-127, D-141): where a day begins. A greeting with a line beneath it and
// today on a card of its own, the few things one starts with, then what was used last – visited on
// this device or changed in its content (NAV-07, M14-3) –, what is coming up and the favorites, each
// on a card as in the brand image. Nothing here changes data except through the commands it offers.
import { SegmentedControl } from "@mantine/core";
import { NotebookPen, PenLine, Search, SquarePen, Table2 } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { UpcomingList } from "../features/calendar/UpcomingList";
import { useUpcoming } from "../features/calendar/useUpcoming";
import { openCommandPalette } from "../features/search/CommandPalette";
import { activeProfile, useProfiles } from "../features/settings/profiles";
import { runSidebarCommand } from "../features/sidebar/sidebarCommands";
import { PageIcon } from "../features/workspace/PageIcon";
import { useRecentPages } from "../features/workspace/recentPages";
import type { PageRecord } from "../features/workspace/tree";
import { CALENDAR_VIEW } from "../features/workspace/views";
import { useWorkspace } from "../features/workspace/WorkspaceProvider";
import { useI18n } from "../i18n/I18nProvider";
import { useDateFormats } from "../ui/dateFormat";
import { mainShortcut } from "../ui/shortcutBindings";
import { type Shortcut, wantsNewTab } from "../ui/shortcuts";
import { useShortcutText } from "../ui/useShortcutText";
import { DateCard } from "./DateCard";
import { greetingFor } from "./greeting";
import classes from "./HomeView.module.css";
import { editedWhen } from "./homeParts";

const UPCOMING_DAYS = 7;
const UPCOMING_LIMIT = 8;
const RECENT_LIMIT = 8;
const MODE_KEY = "ui.home.recentMode";
type Mode = "visited" | "edited";

function storedMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === "edited" ? "edited" : "visited";
  } catch {
    return "visited";
  }
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const heading = useId();
  return (
    <section className={classes.card} aria-labelledby={heading}>
      <div className={classes.cardHead}>
        <h2 id={heading} className={classes.cardTitle}>
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The hour, checked every minute, so the greeting turns with the day. */
function useHour(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function HomeView() {
  const { t, language } = useI18n();
  const workspace = useWorkspace();
  const now = useHour();
  // The name of the active profile, once it has one (D-136).
  const name = activeProfile(useProfiles())?.name.trim() ?? "";
  const greeting = t(greetingFor(now.getHours()));
  const upcoming = useUpcoming(UPCOMING_DAYS);
  const [mode, setMode] = useState<Mode>(storedMode);
  const formats = useDateFormats();
  const keyText = useShortcutText();

  const hasPages = workspace.visibleIds.size > 0;
  const used = useRecentPages(RECENT_LIMIT);
  const recent = mode === "visited" ? used.visited : used.edited;
  const choose = (value: string) => {
    const next: Mode = value === "edited" ? "edited" : "visited";
    setMode(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      // Without storage the choice lasts until the app closes.
    }
  };
  /** The pages above a page, as a quiet note beside its title. */
  const pathOf = (page: PageRecord): string => {
    const titles: string[] = [];
    const seen = new Set<string>();
    for (let id = page.parentId; id !== null && !seen.has(id); ) {
      seen.add(id);
      const parent = workspace.pages.get(id);
      if (!parent) break;
      titles.unshift(parent.title || t("sidebar.untitled"));
      id = parent.parentId;
    }
    return titles.join(" › ");
  };
  /** When a page in the list of changed pages was changed last. */
  const whenOf = (page: PageRecord): string | null => {
    const at = used.editedAt.get(page.id);
    return at === undefined ? null : editedWhen(at, now, language, formats, t("home.yesterday"));
  };
  const row = (page: PageRecord, when: string | null = null) => {
    const path = pathOf(page);
    return (
      <button
        key={page.id}
        type="button"
        className={classes.row}
        onClick={(event) =>
          wantsNewTab(event) ? workspace.openInNewTab(page.id) : workspace.select(page.id)
        }
        onAuxClick={(event) => {
          if (event.button === 1) workspace.openInNewTab(page.id);
        }}
      >
        <PageIcon kind={page.kind} />
        <span className={classes.rowTitle}>{page.title || t("editor.titlePlaceholder")}</span>
        {path && <span className={classes.rowPath}>{path}</span>}
        {when && <span className={classes.rowWhen}>{when}</span>}
      </button>
    );
  };
  const starts: { label: string; icon: ReactNode; keys?: Shortcut; run: () => void }[] = [
    {
      label: t("sidebar.newPage"),
      icon: <SquarePen size={18} aria-hidden />,
      keys: mainShortcut("newPage"),
      run: () => runSidebarCommand("newPage"),
    },
    {
      label: t("daily.today"),
      icon: <NotebookPen size={18} aria-hidden />,
      keys: mainShortcut("today"),
      run: () => runSidebarCommand("todayNote"),
    },
    {
      label: t("sidebar.newCollection"),
      icon: <Table2 size={18} aria-hidden />,
      run: () => runSidebarCommand("newCollection"),
    },
    {
      label: t("sidebar.newCanvas"),
      icon: <PenLine size={18} aria-hidden />,
      run: () => runSidebarCommand("newCanvas"),
    },
    {
      label: t("home.search"),
      icon: <Search size={18} aria-hidden />,
      keys: mainShortcut("palette"),
      run: openCommandPalette,
    },
  ];

  return (
    <section className={classes.home} aria-label={t("home.label")}>
      <div className={classes.top}>
        <header className={classes.head}>
          <h1 className={classes.greeting}>
            {name ? t("home.greetingWithName", { greeting, name }) : greeting}
          </h1>
          <p className={classes.tagline}>
            {hasPages ? t("home.tagline") : t("content.empty.text")}
          </p>
        </header>
        <DateCard now={now} onOpen={() => workspace.select(CALENDAR_VIEW)} />
      </div>
      <Section title={t("home.start")}>
        {/* biome-ignore lint/a11y/useSemanticElements: a group of buttons under one name, not a form's fieldset. */}
        <div className={classes.starts} role="group" aria-label={t("home.start")}>
          {starts.map((start) => (
            <button key={start.label} type="button" className={classes.start} onClick={start.run}>
              <span className={classes.startIcon}>{start.icon}</span>
              <span className={classes.startLabel}>{start.label}</span>
              {start.keys && (
                <kbd className={classes.kbd} aria-hidden>
                  {keyText(start.keys)}
                </kbd>
              )}
            </button>
          ))}
        </div>
      </Section>
      <div className={classes.columns}>
        <Section
          title={t("home.recent")}
          action={
            <SegmentedControl
              size="xs"
              aria-label={t("home.recentMode")}
              value={mode}
              onChange={choose}
              data={[
                { value: "visited", label: t("home.recentVisited") },
                { value: "edited", label: t("home.recentEdited") },
              ]}
            />
          }
        >
          {recent.length === 0 ? (
            <p className={classes.none}>{t("home.recentNone")}</p>
          ) : (
            <div className={classes.rows}>
              {recent.map((page) => row(page, mode === "edited" ? whenOf(page) : null))}
            </div>
          )}
        </Section>
        <div className={classes.side}>
          <Section
            title={t("home.upcoming")}
            action={
              <button
                type="button"
                className={classes.link}
                onClick={() => workspace.select(CALENDAR_VIEW)}
              >
                {t("home.openCalendar")}
              </button>
            }
          >
            {upcoming && (
              <UpcomingList
                groups={upcoming}
                ownId={workspace.calendarSetup?.collectionId ?? null}
                limit={UPCOMING_LIMIT}
                days={UPCOMING_DAYS}
                onOpen={(event) =>
                  workspace.select(event.external ? CALENDAR_VIEW : event.recordId)
                }
                onShowAll={() => workspace.select(CALENDAR_VIEW)}
              />
            )}
          </Section>
          {workspace.favorites.length > 0 && (
            <Section title={t("home.favorites")}>
              <div className={classes.rows}>{workspace.favorites.map((page) => row(page))}</div>
            </Section>
          )}
        </div>
      </div>
    </section>
  );
}
