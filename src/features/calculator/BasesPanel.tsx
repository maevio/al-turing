// Number systems: a whole number in binary, octal, decimal and hex at once, how many bits it needs,
// its character, and its bit pattern in a register of 8 to 64 bits (two's complement).
import { SegmentedControl, TextInput } from "@mantine/core";
import { useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import {
  asSigned,
  BASES,
  type Base,
  bitPattern,
  bitsNeeded,
  characterOf,
  detectBase,
  formatInBase,
  formatPattern,
  parseInBase,
  WIDTHS,
  type Width,
} from "./bases";
import classes from "./calculator.module.css";
import { ResultList, type ResultRow } from "./ResultList";
import { useStoredChoice } from "./useStoredChoice";

const BASE_KEYS = ["2", "8", "10", "16"] as const;
const WIDTH_KEYS = ["8", "16", "32", "64"] as const;

export function BasesPanel() {
  const { t } = useI18n();
  const [input, setInput] = useState("");
  const [baseKey, setBaseKey] = useStoredChoice("ui.calculator.base", BASE_KEYS, "10");
  const [widthKey, setWidthKey] = useStoredChoice("ui.calculator.width", WIDTH_KEYS, "8");
  const width = Number(widthKey) as Width;
  // A prefix (0x, 0b, 0o) says the system by itself.
  const base = detectBase(input) ?? (Number(baseKey) as Base);
  const value = input.trim() ? parseInBase(input, base) : null;
  const name = (of: Base) => t(`calculator.bases.base${of}`);

  const rows: ResultRow[] = [];
  if (value !== null) {
    for (const of of BASES) {
      rows.push({
        label: name(of),
        value: formatInBase(value, of),
        copy: formatInBase(value, of, false),
      });
    }
    const bits = bitsNeeded(value);
    rows.push({ label: t("calculator.bases.bits"), value: String(bits), copy: String(bits) });
    rows.push({
      label: t("calculator.bases.bytes"),
      value: String(Math.ceil(bits / 8)),
      copy: String(Math.ceil(bits / 8)),
    });
    const character = characterOf(value);
    if (character) {
      const shown = character.control
        ? t("calculator.bases.control", { name: character.shown })
        : t("calculator.bases.printable", { char: character.shown });
      rows.push({
        label: t("calculator.bases.character"),
        value: `${shown} · ${character.codePoint}`,
        copy: character.control ? character.codePoint : character.shown,
      });
    }
  }

  const pattern = value === null ? null : bitPattern(value, width);
  const registerRows: ResultRow[] =
    pattern === null
      ? []
      : [
          {
            label: t("calculator.bases.pattern", { width }),
            value: formatPattern(pattern, width, 2),
            copy: formatPattern(pattern, width, 2).replaceAll(" ", ""),
          },
          {
            label: t("calculator.bases.patternHex", { width }),
            value: formatPattern(pattern, width, 16),
            copy: formatPattern(pattern, width, 16).replaceAll(" ", ""),
          },
          {
            label: t("calculator.bases.signed"),
            value: asSigned(pattern, width).toString(),
            copy: asSigned(pattern, width).toString(),
          },
          {
            label: t("calculator.bases.unsigned"),
            value: pattern.toString(),
            copy: pattern.toString(),
          },
        ];

  return (
    <div className={classes.panel}>
      <div className={classes.inputRow}>
        <TextInput
          className={classes.grow}
          value={input}
          onChange={(event) => setInput(event.currentTarget.value)}
          label={t("calculator.bases.input")}
          placeholder={t("calculator.bases.placeholder")}
          autoComplete="off"
          spellCheck={false}
          classNames={{ input: classes.monoInput }}
          error={
            input.trim() && value === null
              ? t("calculator.bases.invalid", { base: name(base) })
              : null
          }
        />
        <SegmentedControl
          value={String(base)}
          onChange={(next) => setBaseKey(next as (typeof BASE_KEYS)[number])}
          disabled={detectBase(input) !== null}
          aria-label={t("calculator.bases.from")}
          data={BASES.map((of) => ({ value: String(of), label: t(`calculator.bases.short${of}`) }))}
        />
      </div>

      {rows.length > 0 && <ResultList rows={rows} label={t("calculator.results")} />}

      {value !== null && (
        <section className={classes.section} aria-label={t("calculator.bases.register")}>
          <div className={classes.sectionHead}>
            <h2 className={classes.heading}>{t("calculator.bases.register")}</h2>
            <SegmentedControl
              size="xs"
              value={widthKey}
              onChange={(next) => setWidthKey(next as (typeof WIDTH_KEYS)[number])}
              aria-label={t("calculator.bases.width")}
              data={WIDTHS.map((of) => ({
                value: String(of),
                label: t("calculator.bases.widthBits", { width: of }),
              }))}
            />
          </div>
          {pattern === null ? (
            <p className={classes.hint}>{t("calculator.bases.noFit", { width })}</p>
          ) : (
            <ResultList rows={registerRows} label={t("calculator.bases.register")} />
          )}
        </section>
      )}
    </div>
  );
}
