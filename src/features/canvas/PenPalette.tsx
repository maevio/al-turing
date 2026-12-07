// The pens, the eraser and the lasso at hand below the canvas (INK-03, INK-05, INK-07).
import { ActionIcon, Button, Popover, Slider, Stack, Text, Tooltip } from "@mantine/core";
import { Eraser, Lasso, SlidersHorizontal } from "lucide-react";
import { useI18n } from "../../i18n/I18nProvider";
import { penColors } from "../../ui/tokens";
import classes from "./canvas.module.css";
import { PEN_WIDTHS, type Pen } from "./pens";

interface Props {
  pens: Pen[];
  /** The pen in use, or the last one when another tool is in use. */
  penId: string;
  penInUse: boolean;
  erasing: boolean;
  lassoing: boolean;
  onPen: (pen: Pen) => void;
  onPenChange: (pen: Pen) => void;
  onEraser: () => void;
  onLasso: () => void;
}

const dotSize = (width: number) => Math.min(20, 5 + width * 2.5);

export function PenPalette(props: Props) {
  const { t } = useI18n();
  const current = props.pens.find((pen) => pen.id === props.penId) ?? props.pens[0];
  return (
    <fieldset className={classes.palette} aria-label={t("canvas.tools")}>
      {props.pens.map((pen, at) => {
        const label = t("canvas.pen", { number: at + 1 });
        return (
          <Tooltip key={pen.id} label={label}>
            <ActionIcon
              variant={props.penInUse && pen.id === props.penId ? "light" : "subtle"}
              aria-label={label}
              aria-pressed={props.penInUse && pen.id === props.penId}
              onClick={() => props.onPen(pen)}
            >
              <span
                className={classes.penDot}
                style={{
                  width: dotSize(pen.width),
                  height: dotSize(pen.width),
                  background: pen.color,
                }}
              />
            </ActionIcon>
          </Tooltip>
        );
      })}
      {current && (
        <Popover position="top" withArrow shadow="md">
          <Popover.Target>
            <Tooltip label={t("canvas.penSettings")}>
              <ActionIcon variant="subtle" aria-label={t("canvas.penSettings")}>
                <SlidersHorizontal size={16} />
              </ActionIcon>
            </Tooltip>
          </Popover.Target>
          <Popover.Dropdown>
            <Stack gap="xs" className={classes.penSettings}>
              <Text size="sm">{t("canvas.penColor")}</Text>
              <div className={classes.penColors}>
                {Object.values(penColors).map((color) => (
                  <Button
                    key={color}
                    variant="default"
                    size="compact-xs"
                    aria-label={color}
                    aria-pressed={current.color === color}
                    onClick={() => props.onPenChange({ ...current, color })}
                  >
                    <span
                      className={classes.penDot}
                      style={{ width: 14, height: 14, background: color }}
                    />
                  </Button>
                ))}
              </div>
              <Text size="sm">{t("canvas.penWidth")}</Text>
              <Slider
                thumbLabel={t("canvas.penWidth")}
                min={PEN_WIDTHS.min}
                max={PEN_WIDTHS.max}
                step={PEN_WIDTHS.step}
                value={current.width}
                onChange={(width) => props.onPenChange({ ...current, width })}
              />
            </Stack>
          </Popover.Dropdown>
        </Popover>
      )}
      <span className={classes.paletteGap} />
      <Tooltip label={t("canvas.eraser")}>
        <ActionIcon
          variant={props.erasing ? "light" : "subtle"}
          aria-label={t("canvas.eraser")}
          aria-pressed={props.erasing}
          onClick={props.onEraser}
        >
          <Eraser size={16} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label={t("canvas.lasso")}>
        <ActionIcon
          variant={props.lassoing ? "light" : "subtle"}
          aria-label={t("canvas.lasso")}
          aria-pressed={props.lassoing}
          onClick={props.onLasso}
        >
          <Lasso size={16} />
        </ActionIcon>
      </Tooltip>
    </fieldset>
  );
}
