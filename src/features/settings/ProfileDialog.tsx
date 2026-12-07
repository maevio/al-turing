// Making or changing a profile (D-136): its name, the color of its tile and its picture. A new profile
// starts with an empty workspace of its own and becomes the active one at once, which reloads the app; a
// change to an existing profile shows right away. A picture of one's own is kept in the profile itself
// as a small data address: a profile belongs to the device, not to a workspace.
import { Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { useId, useState } from "react";
import { createProfile, type ProfileEntry, type ProfileLook, updateProfile } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { PicturePicker } from "./PicturePicker";
import { PictureTile } from "./PictureTile";
import { profileName, refreshProfiles } from "./profiles";
import { SwitchStatusModal } from "./SwitchStatusModal";
import classes from "./settings.module.css";
import { dataUrlOf } from "./shrinkImage";
import { type SwitchStatus, switchAndReload } from "./switching";
import { TileColorPicker } from "./TileColorPicker";

const MAX_NAME_CHARS = 100;

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

/** `profile` null makes a new one. Mounted only while open, so each opening starts afresh. */
export function ProfileDialog({
  profile,
  onClose,
}: {
  profile: ProfileEntry | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [look, setLook] = useState<ProfileLook>({
    name: profile?.name ?? "",
    picture: profile?.picture ?? null,
    color: profile?.color ?? null,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<SwitchStatus>({ kind: "idle" });
  const colorId = useId();
  const pictureId = useId();
  const isNew = profile === null;
  // While a new profile is being made, the dialog stays: it shows why if that fails.
  const busy = status.kind === "busy";
  const named = look.name.trim() !== "";
  const shownName = named || !isNew ? profileName(look, t) : "";

  const save = async () => {
    if (busy || saving) return;
    if (isNew) {
      if (!named) return;
      void switchAndReload(() => createProfile(look, t("workspace.defaultName")), setStatus);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateProfile(profile.id, look);
      await refreshProfiles();
      onClose();
    } catch (failure) {
      setError(t("profiles.saveFailed", { message: messageOf(failure) }));
      setSaving(false);
    }
  };

  return (
    <>
      <Modal
        opened
        onClose={() => !busy && onClose()}
        closeOnEscape={!busy}
        title={t(isNew ? "profiles.newTitle" : "profiles.editTitle")}
        size="lg"
      >
        <Stack gap="sm">
          <div className={classes.lookPreview}>
            <PictureTile
              name={shownName}
              picture={look.picture}
              color={look.color}
              size="large"
              round
            />
            <TextInput
              data-autofocus
              className={classes.profileName}
              label={t("profiles.name")}
              placeholder={t("profiles.namePlaceholder")}
              value={look.name}
              maxLength={MAX_NAME_CHARS}
              onChange={(event) => {
                const name = event.currentTarget.value;
                setLook((current) => ({ ...current, name }));
              }}
              onKeyDown={(event) => event.key === "Enter" && void save()}
            />
          </div>

          <Text size="sm" fw={600} id={colorId}>
            {t("profiles.color")}
          </Text>
          <TileColorPicker
            value={look.color}
            labelledBy={colorId}
            onChange={(color) => setLook((current) => ({ ...current, color }))}
          />

          <Text size="sm" fw={600} id={pictureId}>
            {t("profiles.picture")}
          </Text>
          <PicturePicker
            name={shownName}
            value={look.picture}
            labelledBy={pictureId}
            onChange={(picture) => setLook((current) => ({ ...current, picture }))}
            storeImage={dataUrlOf}
          />

          {isNew && (
            <Text size="sm" className={classes.muted}>
              {t("profiles.newHint")}
            </Text>
          )}
          {error && (
            <Text role="alert" c="var(--bw-danger)">
              {error}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" disabled={busy} onClick={onClose}>
              {t("profiles.cancel")}
            </Button>
            <Button loading={saving || busy} disabled={isNew && !named} onClick={() => void save()}>
              {t(isNew ? "profiles.create" : "profiles.save")}
            </Button>
          </Group>
        </Stack>
      </Modal>
      <SwitchStatusModal
        status={status}
        what="profile"
        onClose={() => setStatus({ kind: "idle" })}
      />
    </>
  );
}
