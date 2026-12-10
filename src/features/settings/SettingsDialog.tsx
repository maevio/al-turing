// Settings (SET-01, SET-06, SET-10, D-134): categories on the left, first what concerns only this device
// (appearance, page text, sidebar, language) and the overview of the keyboard shortcuts, then the profiles of
// this device (D-136) and the workspace (its picture, storage location, backups, export and import), network
// and privacy, about. Opened from the sidebar or
// with Cmd/Ctrl+, (the usual shortcut on every system).
import { Loader, Modal, Stack, Tabs, Text } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { getSettings, type SettingsView } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { useEscapeInTopDialog } from "../../ui/useEscapeInTopDialog";
import { AppImportDialog } from "../import/AppImportDialog";
import { SidebarItemsSetting } from "../sidebar/SidebarItemsSetting";
import { AboutSection } from "./AboutSection";
import { AppearanceSection } from "./AppearanceSection";
import { BackupSection } from "./BackupSection";
import { DataSection } from "./DataSection";
import { useDataActions } from "./dataActions";
import { EditorTextSection } from "./EditorTextSection";
import { LanguageSection } from "./LanguageSection";
import { NetworkSection } from "./NetworkSection";
import type { SettingsTab } from "./openSettings";
import { ProfilesSection } from "./ProfilesSection";
import { ShortcutsSection } from "./ShortcutsSection";
import { StorageSection } from "./StorageSection";
import classes from "./settings.module.css";
import { WorkspaceLookPicker } from "./WorkspaceLookPicker";

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

export function SettingsDialog({
  opened,
  tab,
  onClose,
}: {
  opened: boolean;
  /** The tab shown first each time the dialog opens. */
  tab: SettingsTab;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const data = useDataActions();
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [appImport, setAppImport] = useState(false);
  // Escape in a dialog opened from here (a profile, a backup, a shortcut) closes only that dialog.
  const dialog = useRef<HTMLDivElement>(null);
  useEscapeInTopDialog(opened, onClose, dialog);

  useEffect(() => {
    if (!opened) return;
    setError(null);
    getSettings().then(setSettings, (failure: unknown) => setError(messageOf(failure)));
  }, [opened]);

  return (
    <>
      <Modal
        ref={dialog}
        opened={opened}
        onClose={onClose}
        closeOnEscape={false}
        title={t("settings.title")}
        size={960}
      >
        {error && (
          <Text role="alert" c="var(--bw-danger)">
            {t("settings.loadError", { message: error })}
          </Text>
        )}
        {!settings && !error && <Loader size="sm" />}
        {settings && (
          <Tabs
            defaultValue={tab}
            keepMounted={false}
            orientation="vertical"
            classNames={{
              root: classes.categories,
              list: classes.categoryList,
              tabLabel: classes.categoryLabel,
              panel: classes.category,
            }}
          >
            <Tabs.List aria-label={t("settings.categories")}>
              <Tabs.Tab value="appearance">{t("settings.tabs.appearance")}</Tabs.Tab>
              <Tabs.Tab value="editor">{t("settings.tabs.editor")}</Tabs.Tab>
              <Tabs.Tab value="sidebar">{t("settings.tabs.sidebar")}</Tabs.Tab>
              <Tabs.Tab value="language">{t("settings.tabs.language")}</Tabs.Tab>
              <Tabs.Tab value="shortcuts">{t("settings.tabs.shortcuts")}</Tabs.Tab>
              <Tabs.Tab value="profiles">{t("settings.tabs.profiles")}</Tabs.Tab>
              <Tabs.Tab value="workspace">{t("settings.tabs.workspace")}</Tabs.Tab>
              <Tabs.Tab value="backups" disabled={!settings.available}>
                {t("settings.tabs.backups")}
              </Tabs.Tab>
              <Tabs.Tab value="data" disabled={!settings.available}>
                {t("settings.tabs.data")}
              </Tabs.Tab>
              <Tabs.Tab value="network">{t("settings.tabs.network")}</Tabs.Tab>
              <Tabs.Tab value="about">{t("settings.tabs.about")}</Tabs.Tab>
            </Tabs.List>
            <Tabs.Panel value="appearance">
              <AppearanceSection />
            </Tabs.Panel>
            <Tabs.Panel value="editor">
              <EditorTextSection />
            </Tabs.Panel>
            <Tabs.Panel value="sidebar">
              <SidebarItemsSetting />
            </Tabs.Panel>
            <Tabs.Panel value="language">
              <LanguageSection />
            </Tabs.Panel>
            <Tabs.Panel value="shortcuts">
              <ShortcutsSection />
            </Tabs.Panel>
            <Tabs.Panel value="profiles">
              <ProfilesSection />
            </Tabs.Panel>
            <Tabs.Panel value="workspace">
              <Stack gap="xl">
                {settings.available && <WorkspaceLookPicker />}
                <StorageSection settings={settings} onChange={setSettings} />
              </Stack>
            </Tabs.Panel>
            <Tabs.Panel value="backups">
              <BackupSection settings={settings} onChange={setSettings} />
            </Tabs.Panel>
            <Tabs.Panel value="data">
              <DataSection
                data={data}
                onAppImport={() => {
                  // The settings step aside: what is imported shows up in the pages behind them.
                  onClose();
                  setAppImport(true);
                }}
              />
            </Tabs.Panel>
            <Tabs.Panel value="network">
              <NetworkSection settings={settings} />
            </Tabs.Panel>
            <Tabs.Panel value="about">
              <AboutSection />
            </Tabs.Panel>
          </Tabs>
        )}
      </Modal>
      {data.dialog}
      <AppImportDialog
        opened={appImport}
        onClose={() => setAppImport(false)}
        onImportArchive={() => void data.importMarkdown()}
      />
    </>
  );
}
