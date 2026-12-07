// A part of the sidebar under a heading that folds it away (M18-2, D-92). Which parts are folded is
// remembered on this device, like the expanded rows of the page tree (UI state, no user data).
import { ChevronRight } from "lucide-react";
import { type ButtonHTMLAttributes, type ReactNode, useId, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./Sidebar.module.css";

const STORAGE_KEY = "ui.sidebar.collapsed";

function loadCollapsed(): Set<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function saveCollapsed(id: string, collapsed: boolean): void {
  const ids = loadCollapsed();
  if (collapsed) ids.add(id);
  else ids.delete(id);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // Without storage the section simply opens again next time.
  }
}

interface Props {
  /** Remembers the folded state under this name. */
  id: string;
  title: string;
  /** Shown after the title, e.g. how many favorites there are. */
  count?: number;
  /** Takes the remaining height when open (the page tree). */
  grow?: boolean;
  /** A button beside the heading (e.g. a new area). */
  action?: ReactNode;
  /** More for the heading, e.g. dragging the section to another place in the sidebar (D-131). */
  headingProps?: ButtonHTMLAttributes<HTMLButtonElement>;
  children: ReactNode;
}

export function SidebarSection({
  id,
  title,
  count,
  grow = false,
  action,
  headingProps,
  children,
}: Props) {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(() => loadCollapsed().has(id));
  const body = useId();
  const toggle = () => {
    saveCollapsed(id, !collapsed);
    setCollapsed(!collapsed);
  };
  return (
    <div
      className={grow && !collapsed ? `${classes.section} ${classes.sectionGrow}` : classes.section}
    >
      <div className={classes.sectionHead}>
        <button
          {...headingProps}
          type="button"
          className={classes.sectionHeading}
          aria-expanded={!collapsed}
          aria-controls={body}
          title={collapsed ? t("sidebar.expandSection") : t("sidebar.collapseSection")}
          onClick={toggle}
        >
          <ChevronRight
            size={12}
            aria-hidden
            className={classes.sectionChevron}
            data-open={!collapsed}
          />
          <span>{title}</span>
          {count !== undefined && <span className={classes.sectionCount}>{count}</span>}
        </button>
        {action}
      </div>
      {!collapsed && (
        <div id={body} className={classes.sectionBody}>
          {children}
        </div>
      )}
    </div>
  );
}
