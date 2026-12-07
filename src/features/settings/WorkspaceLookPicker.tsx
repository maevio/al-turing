// The picture and tile color of the open workspace (D-129, D-136). Stored in the workspace, so the tile
// looks the same on every device it is opened on; without one it shows the logo of the app (D-141). A
// picture of one's own is kept as an attachment of the workspace, like a picture on a page: it travels
// with the workspace, and the clean-up of attachments counts it as used.
import { Stack, Text, VisuallyHidden } from "@mantine/core";
import { useId } from "react";
import { PRODUCT_NAME } from "../../app/product";
import { useI18n } from "../../i18n/I18nProvider";
import { uploadFile } from "../editor/attachments";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { PicturePicker } from "./PicturePicker";
import classes from "./settings.module.css";
import { TileColorPicker } from "./TileColorPicker";
import { WorkspaceTile } from "./WorkspaceTile";

/** In a dialog the dialog's title names it; the heading here then only labels the selection. */
export function WorkspaceLookPicker({ inDialog = false }: { inDialog?: boolean }) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const name = workspace.name ?? PRODUCT_NAME;
  const { icon, iconColor } = workspace.look;
  const ready = workspace.status.kind === "ready";
  // The selection opens in the settings and from the sidebar's menu: ids of their own.
  const titleId = useId();
  const colorId = useId();

  const storeImage = (picture: Blob) => {
    const extension = picture.type === "image/png" ? "png" : "jpg";
    return uploadFile(
      new File([picture], `${t("workspaceLook.fileName")}.${extension}`, { type: picture.type }),
    );
  };

  return (
    <Stack gap="sm">
      {inDialog ? (
        <VisuallyHidden id={titleId}>{t("workspaceLook.title")}</VisuallyHidden>
      ) : (
        <Text fw={600} id={titleId}>
          {t("workspaceLook.title")}
        </Text>
      )}
      <div className={classes.lookPreview}>
        <WorkspaceTile name={name} look={workspace.look} size="large" />
        <Stack gap={2}>
          <Text fw={600}>{name}</Text>
          <Text size="sm" className={classes.muted}>
            {t("workspaceLook.hint")}
          </Text>
        </Stack>
      </div>

      <Text size="sm" fw={600} id={colorId}>
        {t("workspaceLook.color")}
      </Text>
      {/* The logo brings its own colors: the tile color is for a letter, symbol or emoji. */}
      <TileColorPicker
        value={iconColor}
        labelledBy={colorId}
        disabled={!ready || !icon}
        onChange={(next) => workspace.setLook({ iconColor: next })}
      />

      <PicturePicker
        name={name}
        value={icon}
        labelledBy={titleId}
        disabled={!ready}
        onChange={(next) => workspace.setLook({ icon: next })}
        storeImage={storeImage}
        brand
      />
    </Stack>
  );
}
