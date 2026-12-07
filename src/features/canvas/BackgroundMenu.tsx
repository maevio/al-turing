// Choosing the background of a canvas (CV-07, TPL-08, D-110): pattern and spacing, stored in the
// canvas document. No step of Excalidraw's undo: it is a setting of the page, like its title. The
// menu gives its items the role of a menu item, which knows no check mark: the chosen one is marked
// as current.
import { ActionIcon, Menu, Tooltip } from "@mantine/core";
import { Check, Grid3x3 } from "lucide-react";
import type * as Y from "yjs";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import classes from "./canvas.module.css";
import {
  type Background,
  PATTERNS,
  type Pattern,
  SPACINGS,
  type SpacingName,
  setBackground,
} from "./canvasBackground";

const PATTERN_NAMES: Record<Pattern, MessageKey> = {
  blank: "canvas.background.blank",
  grid: "canvas.background.grid",
  lines: "canvas.background.lines",
  dots: "canvas.background.dots",
};

const SPACING_NAMES: Record<SpacingName, MessageKey> = {
  narrow: "canvas.background.narrow",
  medium: "canvas.background.medium",
  wide: "canvas.background.wide",
};

const SPACING_ORDER: SpacingName[] = ["narrow", "medium", "wide"];

const mark = (on: boolean) =>
  on ? <Check size={14} /> : <span aria-hidden className={classes.checkSpace} />;

interface Props {
  doc: Y.Doc;
  background: Background;
}

export function BackgroundMenu({ doc, background }: Props) {
  const { t } = useI18n();
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <Tooltip label={t("canvas.background.choose")}>
          <ActionIcon variant="default" aria-label={t("canvas.background.choose")}>
            <Grid3x3 size={16} />
          </ActionIcon>
        </Tooltip>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>{t("canvas.background")}</Menu.Label>
        {PATTERNS.map((pattern) => (
          <Menu.Item
            key={pattern}
            aria-current={background.pattern === pattern}
            leftSection={mark(background.pattern === pattern)}
            onClick={() => setBackground(doc, { pattern })}
          >
            {t(PATTERN_NAMES[pattern])}
          </Menu.Item>
        ))}
        <Menu.Divider />
        <Menu.Label>{t("canvas.background.spacing")}</Menu.Label>
        {SPACING_ORDER.map((name) => (
          <Menu.Item
            key={name}
            aria-current={background.spacing === SPACINGS[name]}
            disabled={background.pattern === "blank"}
            leftSection={mark(background.spacing === SPACINGS[name])}
            onClick={() => setBackground(doc, { spacing: SPACINGS[name] })}
          >
            {t(SPACING_NAMES[name])}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}
