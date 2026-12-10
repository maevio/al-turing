import { MantineProvider, MantineThemeProvider, PasswordInput } from "@mantine/core";
import { type ReactNode, useMemo } from "react";
import { ArchiveDialog } from "../features/archive/ArchiveDialog";
import { PrintHost } from "../features/editor/print/PrintHost";
import { TemplateContentProvider } from "../features/templates/TemplateContentProvider";
import { WorkspaceProvider } from "../features/workspace/WorkspaceProvider";
import { I18nProvider, useI18n } from "../i18n/I18nProvider";
import type { Language } from "../i18n/messages";
import { useAppearance } from "../ui/appearance";
import { useEditorText } from "../ui/editorText";
import { cssVariablesResolver, themeFor } from "../ui/theme";
import { AppearanceEffects } from "./AppearanceEffects";
import { CloseGuard } from "./CloseGuard";
import { DesktopWindow } from "./DesktopWindow";
import { InterfaceZoom } from "./InterfaceZoom";
import { Layout } from "./Layout";
import { NativeUndoGuard } from "./NativeUndoGuard";
import { ScheduleRunner } from "./ScheduleRunner";

/** Root component: theme (light/dark follows the system), translations and the main layout. */
export function App({ language }: { language?: Language } = {}) {
  // The accent and the look of page text chosen on this device (D-129, D-134); the theme is rebuilt
  // only when one of them changes.
  const { accent } = useAppearance();
  const { font, size, width } = useEditorText();
  const theme = useMemo(() => themeFor(accent, { font, size, width }), [accent, font, size, width]);
  return (
    <MantineProvider
      theme={theme}
      defaultColorScheme="auto"
      cssVariablesResolver={cssVariablesResolver}
    >
      <AppearanceEffects />
      <I18nProvider {...(language ? { initial: language } : {})}>
        <InterfaceZoom />
        <LocalizedDefaults>
          <WorkspaceWithName>
            {/* Content buttons in every editor need the templates (TPL-06). */}
            <TemplateContentProvider>
              <Layout />
            </TemplateContentProvider>
            <CloseGuard />
            <PrintHost />
            <ArchiveDialog />
            <ScheduleRunner />
            <NativeUndoGuard />
            {/* Last, so the window shows once everything before it has drawn (D-146). */}
            <DesktopWindow />
          </WorkspaceWithName>
        </LocalizedDefaults>
      </I18nProvider>
    </MantineProvider>
  );
}

/** The default name of a new workspace is translated, so the provider sits inside I18nProvider. */
function WorkspaceWithName({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return <WorkspaceProvider defaultName={t("workspace.defaultName")}>{children}</WorkspaceProvider>;
}

/**
 * Defaults of the component library that carry words: they follow the language, so they are set
 * here inside I18nProvider instead of in the fixed theme (src/ui/theme.ts).
 */
function LocalizedDefaults({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const label = t("common.passwordVisibility");
  const override = useMemo(
    () => ({
      components: {
        PasswordInput: PasswordInput.extend({
          defaultProps: { visibilityToggleButtonProps: { "aria-label": label, title: label } },
        }),
      },
    }),
    [label],
  );
  return <MantineThemeProvider theme={override}>{children}</MantineThemeProvider>;
}
