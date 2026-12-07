// Choosing a picture (D-129, D-136): the first letter of the name, a symbol, an emoji or a picture of
// one's own, with a search over symbols and emoji in German and English. Used for the workspace and for
// profiles; the owner decides where a picture of one's own is kept.
import {
  Button,
  FileButton,
  Group,
  Loader,
  SegmentedControl,
  Text,
  TextInput,
} from "@mantine/core";
import { ImagePlus, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { BrandLogo } from "../../ui/BrandLogo";
import { usePictureUrl } from "../editor/usePictureUrl";
import { type EmojiGroup, emojiName, findEmoji, loadEmoji } from "./emoji";
import { emojiPicture, initialOf, LETTER_PICTURE, pictureOf } from "./picture";
import classes from "./settings.module.css";
import { PictureError, shrinkImage } from "./shrinkImage";
import { WORKSPACE_ICON_GROUPS } from "./workspaceIcons";

type Sheet = "symbols" | "emoji";
type Upload = { kind: "idle" } | { kind: "busy" } | { kind: "error"; message: string };

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

export function PicturePicker(props: {
  /** The name whose first letter is the picture when none is chosen. */
  name: string;
  value: string | null;
  /** The id of the heading that names the whole selection. */
  labelledBy: string;
  disabled?: boolean;
  onChange: (value: string | null) => void;
  /** Keeps a picture of one's own (already made small) and returns the value that shows it. */
  storeImage: (picture: Blob) => Promise<string>;
  /** A workspace: no picture shows the logo of the app, the letter is a choice of its own (D-141). */
  brand?: boolean;
}) {
  const { name, value, labelledBy, disabled = false, onChange, storeImage, brand = false } = props;
  const { t, language } = useI18n();
  const shown = pictureOf(value);
  const ownImage = usePictureUrl(shown.kind === "image" ? shown.url : null);
  const [sheet, setSheet] = useState<Sheet>(shown.kind === "emoji" ? "emoji" : "symbols");
  const [query, setQuery] = useState("");
  // "loading" also asks for them: a try that failed is repeated by setting it again.
  const [emoji, setEmoji] = useState<EmojiGroup[] | "loading" | "failed">("loading");
  const [upload, setUpload] = useState<Upload>({ kind: "idle" });
  const resetFile = useRef<() => void>(null);

  useEffect(() => {
    if (sheet !== "emoji" || emoji !== "loading") return;
    let current = true;
    loadEmoji().then(
      (groups) => {
        if (current) setEmoji(groups);
      },
      () => {
        if (current) setEmoji("failed");
      },
    );
    return () => {
      current = false;
    };
  }, [sheet, emoji]);

  const needle = query.trim().toLocaleLowerCase();
  const symbols = useMemo(
    () =>
      WORKSPACE_ICON_GROUPS.map((group) => ({
        ...group,
        icons: needle
          ? group.icons.filter(
              (candidate) =>
                t(candidate.label).toLocaleLowerCase().includes(needle) ||
                candidate.id.includes(needle),
            )
          : group.icons,
      })).filter((group) => group.icons.length > 0),
    [needle, t],
  );
  const emojiShown = useMemo(
    () => (Array.isArray(emoji) ? findEmoji(emoji, needle) : []),
    [emoji, needle],
  );

  const choose = async (file: File | null) => {
    resetFile.current?.();
    if (!file) return;
    setUpload({ kind: "busy" });
    try {
      onChange(await storeImage(await shrinkImage(file)));
      setUpload({ kind: "idle" });
    } catch (error) {
      setUpload({
        kind: "error",
        message:
          error instanceof PictureError
            ? t(`picture.${error.reason}`)
            : t("picture.saveFailed", { message: messageOf(error) }),
      });
    }
  };

  const nothingFound =
    sheet === "symbols" ? symbols.length === 0 : Array.isArray(emoji) && emojiShown.length === 0;

  return (
    <>
      <Group gap="sm" wrap="wrap">
        <SegmentedControl
          value={sheet}
          onChange={(next) => setSheet(next === "emoji" ? "emoji" : "symbols")}
          data={[
            { value: "symbols", label: t("picture.symbols") },
            { value: "emoji", label: t("picture.emoji") },
          ]}
          disabled={disabled}
        />
        <FileButton onChange={(file) => void choose(file)} accept="image/*" resetRef={resetFile}>
          {(buttonProps) => (
            <Button
              {...buttonProps}
              variant="default"
              leftSection={<ImagePlus size={16} aria-hidden />}
              loading={upload.kind === "busy"}
              disabled={disabled}
            >
              {t("picture.upload")}
            </Button>
          )}
        </FileButton>
      </Group>
      <Text size="sm" className={classes.muted}>
        {t("picture.uploadHint")}
      </Text>
      {upload.kind === "error" && (
        <Text size="sm" role="alert" c="var(--bw-danger)">
          {upload.message}
        </Text>
      )}
      <TextInput
        aria-label={t(sheet === "emoji" ? "picture.searchEmoji" : "picture.searchSymbol")}
        placeholder={t(sheet === "emoji" ? "picture.searchEmoji" : "picture.searchSymbol")}
        leftSection={<Search size={14} aria-hidden />}
        maw={360}
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
      <fieldset className={classes.iconSheet} aria-labelledby={labelledBy} disabled={disabled}>
        {!needle && (
          <>
            <div className={classes.iconGroupTitle}>
              {t(
                brand
                  ? shown.kind === "image"
                    ? "picture.brandOrOwn"
                    : "picture.brandGroup"
                  : shown.kind === "image"
                    ? "picture.letterOrOwn"
                    : "picture.letterGroup",
              )}
            </div>
            <div className={classes.iconGrid}>
              {brand && (
                <button
                  type="button"
                  className={classes.iconButton}
                  aria-label={t("picture.brand")}
                  aria-pressed={value === null}
                  title={t("picture.brand")}
                  onClick={() => onChange(null)}
                >
                  <BrandLogo />
                </button>
              )}
              <button
                type="button"
                className={classes.iconButton}
                aria-label={t("picture.letter")}
                aria-pressed={shown.kind === "letter" && (!brand || value !== null)}
                title={t("picture.letter")}
                onClick={() => onChange(brand ? LETTER_PICTURE : null)}
              >
                {initialOf(name)}
              </button>
              {shown.kind === "image" && (
                <button
                  type="button"
                  className={classes.iconButton}
                  aria-label={t("picture.own")}
                  aria-pressed
                  title={t("picture.own")}
                  onClick={() => onChange(value)}
                >
                  {ownImage && <img src={ownImage} alt="" draggable={false} />}
                </button>
              )}
            </div>
          </>
        )}
        {sheet === "symbols" &&
          symbols.map((group) => (
            <div key={group.id}>
              <div className={classes.iconGroupTitle}>{t(group.label)}</div>
              <div className={classes.iconGrid}>
                {group.icons.map((candidate) => (
                  <button
                    key={candidate.id}
                    type="button"
                    className={classes.iconButton}
                    aria-label={t(candidate.label)}
                    aria-pressed={value === candidate.id}
                    title={t(candidate.label)}
                    onClick={() => onChange(candidate.id)}
                  >
                    <candidate.Icon size={18} aria-hidden />
                  </button>
                ))}
              </div>
            </div>
          ))}
        {sheet === "emoji" && emoji === "loading" && <Loader size="sm" m="sm" />}
        {sheet === "emoji" && emoji === "failed" && (
          <Group gap="sm">
            <Text size="sm" role="alert" c="var(--bw-danger)">
              {t("picture.emojiFailed")}
            </Text>
            <Button size="xs" variant="default" onClick={() => setEmoji("loading")}>
              {t("picture.retry")}
            </Button>
          </Group>
        )}
        {sheet === "emoji" &&
          emojiShown.map((group) => (
            <div key={group.id} className={classes.emojiGroup}>
              <div className={classes.iconGroupTitle}>{t(`emoji.group.${group.id}`)}</div>
              <div className={classes.iconGrid}>
                {group.emoji.map((entry) => (
                  <button
                    key={entry.emoji}
                    type="button"
                    className={classes.iconButton}
                    data-emoji
                    aria-label={emojiName(entry, language)}
                    aria-pressed={shown.kind === "emoji" && shown.emoji === entry.emoji}
                    title={emojiName(entry, language)}
                    onClick={() => onChange(emojiPicture(entry.emoji))}
                  >
                    {entry.emoji}
                  </button>
                ))}
              </div>
            </div>
          ))}
        {nothingFound && (
          <Text size="sm" className={classes.muted}>
            {t(sheet === "emoji" ? "picture.noEmoji" : "picture.noSymbol")}
          </Text>
        )}
      </fieldset>
    </>
  );
}
