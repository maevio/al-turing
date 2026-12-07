// What the report of an import says, in the user's language. It becomes a page: it stays in the language
// it was imported in, like anything else one writes.
import type { ImportLabels } from "../../core/ipc";
import type { MessageKey } from "../../i18n/messages";

/** `{name}` and the like stay as they are: the core fills them in. */
export function importLabels(t: (key: MessageKey) => string): ImportLabels {
  return {
    title: t("import.report.title"),
    summary: t("import.report.summary"),
    complete: t("import.report.complete"),
    problems: t("import.report.problems"),
    findings: {
      html: t("import.finding.html"),
      brokenLink: t("import.finding.brokenLink"),
      missingFile: t("import.finding.missingFile"),
      tooLarge: t("import.finding.tooLarge"),
      badEncoding: t("import.finding.badEncoding"),
      unusedFile: t("import.finding.unusedFile"),
      recordWithoutRow: t("import.finding.recordWithoutRow"),
      keptAsText: t("import.finding.keptAsText"),
      badArchive: t("import.finding.badArchive"),
      subpageOfRow: t("import.finding.subpageOfRow"),
    },
  };
}
