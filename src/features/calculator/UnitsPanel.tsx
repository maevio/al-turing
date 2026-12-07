// Data units: a size in all units at once (decimal and binary prefixes) and how long it takes to
// move it at a given rate. Number fields take whole expressions ("4,7", "2^10", "1500*8").
import { Select, TextInput } from "@mantine/core";
import { useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./calculator.module.css";
import { evaluate, formatResult } from "./expression";
import { ResultList, type ResultRow } from "./ResultList";
import { convert, RATE_UNITS, SIZE_UNITS, splitDuration, transferSeconds, unitOf } from "./units";
import { useStoredChoice } from "./useStoredChoice";

const SIZE_SYMBOLS = SIZE_UNITS.map((unit) => unit.symbol);
const RATE_SYMBOLS = RATE_UNITS.map((unit) => unit.symbol);

function amountOf(text: string): number | null {
  try {
    const value = evaluate(text);
    return value >= 0 ? value : null;
  } catch {
    return null;
  }
}

export function UnitsPanel() {
  const { t, language } = useI18n();
  const [sizeText, setSizeText] = useState("");
  const [sizeSymbol, setSizeSymbol] = useStoredChoice("ui.calculator.sizeUnit", SIZE_SYMBOLS, "GB");
  const [rateText, setRateText] = useState("");
  const [rateSymbol, setRateSymbol] = useStoredChoice(
    "ui.calculator.rateUnit",
    RATE_SYMBOLS,
    "Mbit/s",
  );
  const size = sizeText.trim() ? amountOf(sizeText) : null;
  const rate = rateText.trim() ? amountOf(rateText) : null;
  const sizeUnit = unitOf(SIZE_UNITS, sizeSymbol) ?? (SIZE_UNITS[0] as (typeof SIZE_UNITS)[number]);
  const rateUnit = unitOf(RATE_UNITS, rateSymbol) ?? (RATE_UNITS[0] as (typeof RATE_UNITS)[number]);
  const number = (value: number) => formatResult(value, language);

  const sizeRows: ResultRow[] =
    size === null
      ? []
      : SIZE_UNITS.map((unit) => {
          const value = convert(size, sizeUnit, unit);
          return {
            label: unit.symbol,
            value: number(value),
            copy: formatResult(value, language, true),
          };
        });

  const seconds =
    size !== null && rate !== null
      ? transferSeconds(size * sizeUnit.bits, rate * rateUnit.bits)
      : null;
  let duration = "";
  if (seconds !== null) {
    const parts = splitDuration(seconds);
    const pieces: string[] = [];
    if (parts.days) pieces.push(t("calculator.units.days", { count: parts.days }));
    if (parts.hours) pieces.push(t("calculator.units.hours", { count: parts.hours }));
    if (parts.minutes) pieces.push(t("calculator.units.minutes", { count: parts.minutes }));
    const rest = Math.round(parts.seconds * 100) / 100;
    if (rest || pieces.length === 0)
      pieces.push(t("calculator.units.seconds", { count: number(rest) }));
    duration = pieces.join(" ");
  }

  return (
    <div className={classes.panel}>
      <section className={classes.section} aria-label={t("calculator.units.size")}>
        <h2 className={classes.heading}>{t("calculator.units.size")}</h2>
        <div className={classes.inputRow}>
          <TextInput
            className={classes.grow}
            value={sizeText}
            onChange={(event) => setSizeText(event.currentTarget.value)}
            label={t("calculator.units.amount")}
            placeholder="4,7"
            autoComplete="off"
            spellCheck={false}
            classNames={{ input: classes.monoInput }}
            error={sizeText.trim() && size === null ? t("calculator.units.invalid") : null}
          />
          <Select
            className={classes.unit}
            value={sizeSymbol}
            onChange={(next) => next && setSizeSymbol(next)}
            data={SIZE_SYMBOLS}
            label={t("calculator.units.unit")}
            allowDeselect={false}
            comboboxProps={{ withinPortal: true }}
          />
        </div>
        {sizeRows.length > 0 && <ResultList rows={sizeRows} label={t("calculator.units.size")} />}
      </section>

      <section className={classes.section} aria-label={t("calculator.units.transfer")}>
        <h2 className={classes.heading}>{t("calculator.units.transfer")}</h2>
        <p className={classes.hint}>{t("calculator.units.transferHint")}</p>
        <div className={classes.inputRow}>
          <TextInput
            className={classes.grow}
            value={rateText}
            onChange={(event) => setRateText(event.currentTarget.value)}
            label={t("calculator.units.rate")}
            placeholder="100"
            autoComplete="off"
            spellCheck={false}
            classNames={{ input: classes.monoInput }}
            error={rateText.trim() && rate === null ? t("calculator.units.invalid") : null}
          />
          <Select
            className={classes.unit}
            value={rateSymbol}
            onChange={(next) => next && setRateSymbol(next)}
            data={RATE_SYMBOLS}
            label={t("calculator.units.unit")}
            allowDeselect={false}
            comboboxProps={{ withinPortal: true }}
          />
        </div>
        {rate === 0 && <p className={classes.error}>{t("calculator.units.zeroRate")}</p>}
        {seconds !== null && (
          <p className={classes.answer} data-testid="calculator-transfer">
            {t("calculator.units.takes", { duration })}
          </p>
        )}
      </section>
    </div>
  );
}
