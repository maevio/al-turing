// "Anstehend" (M19-4): the next events from every collection the calendar shows. It appears once the
// calendar is in use (own events set up) or something is coming up.
import type { ButtonHTMLAttributes } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { UpcomingList } from "../calendar/UpcomingList";
import { useUpcoming } from "../calendar/useUpcoming";
import { CALENDAR_VIEW } from "../workspace/views";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { SidebarSection } from "./SidebarSection";

/** Days "Anstehend" looks ahead, and how many events it lists before pointing to the calendar. */
const UPCOMING_DAYS = 7;
const UPCOMING_LIMIT = 6;

export function UpcomingSection({
  headingProps,
}: {
  headingProps?: ButtonHTMLAttributes<HTMLButtonElement>;
}) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const groups = useUpcoming(UPCOMING_DAYS);
  if (!groups) return null;
  const count = groups.reduce((sum, group) => sum + group.events.length, 0);
  if (count === 0 && !workspace.calendarSetup) return null;
  return (
    <SidebarSection
      id="upcoming"
      title={t("sidebar.upcoming")}
      count={count}
      headingProps={headingProps}
    >
      <section aria-label={t("sidebar.upcoming")}>
        <UpcomingList
          groups={groups}
          ownId={workspace.calendarSetup?.collectionId ?? null}
          limit={UPCOMING_LIMIT}
          days={UPCOMING_DAYS}
          onOpen={(event) => workspace.select(event.external ? CALENDAR_VIEW : event.recordId)}
          onShowAll={() => workspace.select(CALENDAR_VIEW)}
        />
      </section>
    </SidebarSection>
  );
}
