// Views of the app that are not pages but are opened like them (navigation, back/forward, the last
// one after a restart, tabs): the calendar (M19-2, D-93), the start page (M18-3), the marker
// overview (M14-7), the tag overview (NAV-22, D-144), the password manager (M23, internally
// "enigma"), the templates (M16-2), the calculator (M24) and mail (M26).

export const CALENDAR_VIEW = "view:calendar";
export const HOME_VIEW = "view:home";
export const MARKERS_VIEW = "view:markers";
export const TAGS_VIEW = "view:tags";

export const ENIGMA_VIEW = "view:enigma";
export const TEMPLATES_VIEW = "view:templates";
export const CALCULATOR_VIEW = "view:calculator";
export const MAIL_VIEW = "view:mail";

export const APP_VIEWS: ReadonlySet<string> = new Set([
  CALENDAR_VIEW,
  HOME_VIEW,
  MARKERS_VIEW,
  TAGS_VIEW,
  ENIGMA_VIEW,
  TEMPLATES_VIEW,
  CALCULATOR_VIEW,
  MAIL_VIEW,
]);
