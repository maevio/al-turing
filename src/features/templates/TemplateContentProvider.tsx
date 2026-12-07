// Hands every editor of the app the content of block templates for its content buttons (TPL-06,
// D-111). The editor cannot reach the templates itself: they build on the editor, not the other way
// round. Placeholders are filled at the moment of the click, in the language of the interface.
import { type ReactNode, useCallback, useRef } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { TemplateContentContext } from "../editor/contentButton";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { fillPlaceholders } from "./placeholders";
import { templateContent } from "./templateActions";

export function TemplateContentProvider({ children }: { children: ReactNode }) {
  const { language } = useI18n();
  const workspace = useWorkspace();
  // Read at the click: a new template list then does not render every open editor again.
  const templates = useRef(workspace.templates);
  templates.current = workspace.templates;
  const content = useCallback(
    (templateId: string) =>
      templateContent(templates.current, templateId, fillPlaceholders(new Date(), language)),
    [language],
  );
  return (
    <TemplateContentContext.Provider value={content}>{children}</TemplateContentContext.Provider>
  );
}
