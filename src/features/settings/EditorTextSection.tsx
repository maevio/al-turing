// Page text on this device (D-134): the typeface, its size, how wide a page runs and whether spelling
// is checked. Applies to pages, records and the preview of versions at once; text on a canvas keeps
// its own look, so a drawing stays as it was laid out.
import { Button, SegmentedControl, Stack, Switch, Text } from "@mantine/core";
import { RotateCcw } from "lucide-react";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import {
  DEFAULT_EDITOR_TEXT,
  isDefaultEditorText,
  PAGE_WIDTHS,
  type PageWidth,
  setEditorText,
  TEXT_FONTS,
  TEXT_SIZES,
  type TextFont,
  type TextSize,
  useEditorText,
} from "../../ui/editorText";
import { textFonts } from "../../ui/tokens";
import classes from "./settings.module.css";

const FONT_LABELS: Record<TextFont, MessageKey> = {
  sans: "editorText.fontSans",
  serif: "editorText.fontSerif",
  mono: "editorText.fontMono",
};

const SIZE_LABELS: Record<TextSize, MessageKey> = {
  small: "editorText.sizeSmall",
  normal: "editorText.sizeNormal",
  large: "editorText.sizeLarge",
  larger: "editorText.sizeLarger",
};

const WIDTH_LABELS: Record<PageWidth, MessageKey> = {
  normal: "editorText.widthNormal",
  wide: "editorText.widthWide",
  full: "editorText.widthFull",
};

export function EditorTextSection() {
  const { t } = useI18n();
  const text = useEditorText();
  return (
    <Stack gap="lg">
      <Text size="sm" className={classes.muted}>
        {t("editorText.hint")}
      </Text>
      <Stack gap="xs">
        <Text fw={600} id="editor-text-font">
          {t("editorText.font")}
        </Text>
        <SegmentedControl
          aria-labelledby="editor-text-font"
          className={classes.wideChoice}
          value={text.font}
          onChange={(value) => setEditorText({ font: value as TextFont })}
          data={TEXT_FONTS.map((font) => ({
            value: font,
            // Each choice is written in its own typeface, so the difference shows before choosing.
            label: <span style={{ fontFamily: textFonts[font] }}>{t(FONT_LABELS[font])}</span>,
          }))}
        />
      </Stack>
      <Stack gap="xs">
        <Text fw={600} id="editor-text-size">
          {t("editorText.size")}
        </Text>
        <SegmentedControl
          aria-labelledby="editor-text-size"
          className={classes.wideChoice}
          value={text.size}
          onChange={(value) => setEditorText({ size: value as TextSize })}
          data={TEXT_SIZES.map((size) => ({ value: size, label: t(SIZE_LABELS[size]) }))}
        />
      </Stack>
      <Stack gap="xs">
        <Text fw={600} id="editor-text-width">
          {t("editorText.width")}
        </Text>
        <SegmentedControl
          aria-labelledby="editor-text-width"
          className={classes.wideChoice}
          value={text.width}
          onChange={(value) => setEditorText({ width: value as PageWidth })}
          data={PAGE_WIDTHS.map((width) => ({ value: width, label: t(WIDTH_LABELS[width]) }))}
        />
        <Text size="sm" className={classes.muted}>
          {t("editorText.widthHint")}
        </Text>
      </Stack>
      <Stack gap="xs">
        <Switch
          label={t("editorText.spellcheck")}
          checked={text.spellcheck}
          onChange={(event) => setEditorText({ spellcheck: event.currentTarget.checked })}
        />
        <Text size="sm" className={classes.muted}>
          {t("editorText.spellcheckHint")}
        </Text>
      </Stack>
      <div>
        <Button
          variant="subtle"
          color="gray"
          size="compact-sm"
          leftSection={<RotateCcw size={14} />}
          disabled={isDefaultEditorText(text)}
          onClick={() => setEditorText(DEFAULT_EDITOR_TEXT)}
        >
          {t("editorText.reset")}
        </Button>
      </div>
    </Stack>
  );
}
