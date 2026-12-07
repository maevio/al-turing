// The profiles of this device in the settings (D-136): each with its picture and name, to change, to
// switch to, or to take off the list – after asking and never the active one; its workspaces stay and
// join the list of the active profile. And a new profile.
import { Badge, Button, Group, Loader, Modal, Stack, Text } from "@mantine/core";
import { UserPlus } from "lucide-react";
import { useState } from "react";
import { type ProfileEntry, removeProfile, switchProfile } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { PictureTile } from "./PictureTile";
import { ProfileDialog } from "./ProfileDialog";
import { profileName, refreshProfiles, useProfiles } from "./profiles";
import { SwitchStatusModal } from "./SwitchStatusModal";
import classes from "./settings.module.css";
import { type SwitchStatus, switchAndReload } from "./switching";

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

export function ProfilesSection() {
  const { t } = useI18n();
  const profiles = useProfiles();
  const [editing, setEditing] = useState<ProfileEntry | "new" | null>(null);
  const [removing, setRemoving] = useState<ProfileEntry | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [status, setStatus] = useState<SwitchStatus>({ kind: "idle" });

  if (profiles === null) return <Loader size="sm" />;
  if (profiles.length === 0) {
    return (
      <Text role="alert" c="var(--bw-danger)">
        {t("profiles.unavailable")}
      </Text>
    );
  }

  const remove = async (profile: ProfileEntry) => {
    setRemoveError(null);
    try {
      await removeProfile(profile.id);
      await refreshProfiles();
      setRemoving(null);
    } catch (failure) {
      setRemoveError(t("profiles.removeFailed", { message: messageOf(failure) }));
    }
  };

  return (
    <Stack gap="sm">
      <Text size="sm" className={classes.muted}>
        {t("profiles.hint")}
      </Text>
      <ul className={classes.profileList} aria-label={t("settings.tabs.profiles")}>
        {profiles.map((profile) => {
          const name = profileName(profile, t);
          return (
            <li key={profile.id} className={classes.profileRow}>
              <PictureTile
                name={name}
                picture={profile.picture}
                color={profile.color}
                size="large"
                round
              />
              <Text fw={600} truncate className={classes.profileName}>
                {name}
              </Text>
              {profile.active && <Badge variant="light">{t("profiles.active")}</Badge>}
              <Group gap="xs" wrap="nowrap">
                <Button
                  size="xs"
                  variant="default"
                  aria-label={t("profiles.editNamed", { name })}
                  onClick={() => setEditing(profile)}
                >
                  {t("profiles.editShort")}
                </Button>
                {!profile.active && (
                  <Button
                    size="xs"
                    variant="default"
                    aria-label={t("profiles.switchNamed", { name })}
                    onClick={() => void switchAndReload(() => switchProfile(profile.id), setStatus)}
                  >
                    {t("profiles.switch")}
                  </Button>
                )}
                {!profile.active && (
                  <Button
                    size="xs"
                    variant="subtle"
                    color="var(--bw-danger)"
                    aria-label={t("profiles.removeNamed", { name })}
                    onClick={() => {
                      setRemoveError(null);
                      setRemoving(profile);
                    }}
                  >
                    {t("profiles.remove")}
                  </Button>
                )}
              </Group>
            </li>
          );
        })}
      </ul>
      <Group>
        <Button
          variant="default"
          leftSection={<UserPlus size={16} />}
          onClick={() => setEditing("new")}
        >
          {t("profiles.new")}
        </Button>
      </Group>

      {editing && (
        <ProfileDialog
          profile={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}

      <Modal
        opened={removing !== null}
        onClose={() => setRemoving(null)}
        title={t("profiles.removeTitle")}
      >
        {removing && (
          <Stack gap="sm">
            <Text>{t("profiles.removeText", { name: profileName(removing, t) })}</Text>
            {removeError && (
              <Text role="alert" c="var(--bw-danger)">
                {removeError}
              </Text>
            )}
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setRemoving(null)}>
                {t("profiles.cancel")}
              </Button>
              <Button color="var(--bw-danger)" onClick={() => void remove(removing)}>
                {t("profiles.removeConfirm")}
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>

      <SwitchStatusModal
        status={status}
        what="profile"
        onClose={() => setStatus({ kind: "idle" })}
      />
    </Stack>
  );
}
