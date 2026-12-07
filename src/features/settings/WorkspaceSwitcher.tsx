// Profiles and workspaces (D-136, NAV-25): the name of the open workspace at the top of the sidebar. Its
// menu lists the profiles of this device and the workspaces of the active one, changes the profile or
// makes a new one, and creates or opens a workspace. Changing either reloads the app.
import {
  Button,
  Group,
  Loader,
  Menu,
  Modal,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { Check, ChevronDown, FolderOpen, ImageIcon, Plus, UserPen, UserPlus } from "lucide-react";
import { useState } from "react";
import { PRODUCT_NAME } from "../../app/product";
import {
  createWorkspace,
  listWorkspaces,
  openWorkspaceFolder,
  type ProfileEntry,
  switchProfile,
  switchWorkspace,
  type WorkspaceEntry,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { PictureTile } from "./PictureTile";
import { ProfileDialog } from "./ProfileDialog";
import { activeProfile, profileName, useProfiles } from "./profiles";
import { SwitchStatusModal } from "./SwitchStatusModal";
import classes from "./settings.module.css";
import { type SwitchStatus, switchAndReload } from "./switching";
import { WorkspaceLookPicker } from "./WorkspaceLookPicker";
import { WorkspaceTile } from "./WorkspaceTile";

const IDLE: SwitchStatus = { kind: "idle" };

export function WorkspaceSwitcher() {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const profiles = useProfiles();
  const [entries, setEntries] = useState<WorkspaceEntry[] | null>(null);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [status, setStatus] = useState<SwitchStatus>(IDLE);
  const [profileStatus, setProfileStatus] = useState<SwitchStatus>(IDLE);
  // The picture of the workspace, right where it shows (D-136); also in the settings.
  const [choosingLook, setChoosingLook] = useState(false);
  const [editingProfile, setEditingProfile] = useState<ProfileEntry | "new" | null>(null);
  const active = activeProfile(profiles);

  const create = () => {
    const chosen = name.trim();
    if (!chosen) return;
    setNaming(false);
    void switchAndReload(() => createWorkspace(chosen), setStatus);
  };

  return (
    <>
      <Menu
        position="bottom-start"
        withinPortal
        onOpen={() => {
          setEntries(null);
          listWorkspaces().then(setEntries, () => setEntries([]));
        }}
      >
        <Menu.Target>
          <UnstyledButton aria-label={t("workspaces.switch")} className={classes.switcher}>
            {/* Decoration only: the logo has no text and the letter comes from the style, so the
                button's text stays the name. */}
            <WorkspaceTile name={workspace.name ?? PRODUCT_NAME} look={workspace.look} />
            <Text fw={600} size="md" truncate>
              {workspace.name ?? PRODUCT_NAME}
            </Text>
            <ChevronDown size={14} aria-hidden />
          </UnstyledButton>
        </Menu.Target>
        <Menu.Dropdown>
          {/* Without profiles (the settings cannot be read) the menu offers only workspaces. */}
          {profiles && profiles.length > 0 && (
            <>
              <Menu.Label>{t("profiles.label")}</Menu.Label>
              {profiles.map((profile) => (
                <Menu.Item
                  key={profile.id}
                  disabled={profile.active}
                  leftSection={
                    <PictureTile
                      name={profileName(profile, t)}
                      picture={profile.picture}
                      color={profile.color}
                      round
                    />
                  }
                  rightSection={profile.active ? <Check size={14} /> : null}
                  onClick={() =>
                    void switchAndReload(() => switchProfile(profile.id), setProfileStatus)
                  }
                >
                  {profileName(profile, t)}
                </Menu.Item>
              ))}
              {active && (
                <Menu.Item
                  leftSection={<UserPen size={14} />}
                  onClick={() => setEditingProfile(active)}
                >
                  {t("profiles.edit")}
                </Menu.Item>
              )}
              <Menu.Item
                leftSection={<UserPlus size={14} />}
                onClick={() => setEditingProfile("new")}
              >
                {t("profiles.new")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Label>{t("workspaces.label")}</Menu.Label>
            </>
          )}
          {entries === null && <Loader size="xs" m="xs" />}
          {entries?.map((entry) => (
            <Menu.Item
              key={entry.path}
              disabled={entry.current || !entry.available}
              leftSection={entry.current ? <Check size={14} /> : <span className={classes.icon} />}
              title={entry.path}
              onClick={() => void switchAndReload(() => switchWorkspace(entry.path), setStatus)}
            >
              {entry.name}
              {!entry.available && ` (${t("workspaces.unavailable")})`}
            </Menu.Item>
          ))}
          <Menu.Divider />
          <Menu.Item
            leftSection={<ImageIcon size={14} />}
            disabled={workspace.status.kind !== "ready"}
            onClick={() => setChoosingLook(true)}
          >
            {t("workspaces.changeLook")}
          </Menu.Item>
          <Menu.Item
            leftSection={<Plus size={14} />}
            onClick={() => {
              setName("");
              setNaming(true);
            }}
          >
            {t("workspaces.new")}
          </Menu.Item>
          <Menu.Item
            leftSection={<FolderOpen size={14} />}
            onClick={() => void switchAndReload(openWorkspaceFolder, setStatus)}
          >
            {t("workspaces.open")}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>

      <Modal
        opened={choosingLook}
        onClose={() => setChoosingLook(false)}
        title={t("workspaceLook.title")}
        size="lg"
      >
        <WorkspaceLookPicker inDialog />
      </Modal>

      {editingProfile && (
        <ProfileDialog
          profile={editingProfile === "new" ? null : editingProfile}
          onClose={() => setEditingProfile(null)}
        />
      )}

      <Modal opened={naming} onClose={() => setNaming(false)} title={t("workspaces.newTitle")}>
        <Stack gap="sm">
          <TextInput
            data-autofocus
            label={t("workspaces.nameLabel")}
            placeholder={t("workspaces.namePlaceholder")}
            value={name}
            maxLength={100}
            onChange={(event) => setName(event.currentTarget.value)}
            onKeyDown={(event) => event.key === "Enter" && create()}
          />
          <Text className={classes.muted}>{t("workspaces.newHint")}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setNaming(false)}>
              {t("workspaces.cancel")}
            </Button>
            <Button disabled={!name.trim()} onClick={create}>
              {t("workspaces.create")}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <SwitchStatusModal status={status} what="workspace" onClose={() => setStatus(IDLE)} />
      <SwitchStatusModal
        status={profileStatus}
        what="profile"
        onClose={() => setProfileStatus(IDLE)}
      />
    </>
  );
}
