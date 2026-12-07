// The calculator itself: a line to type in, the result while typing, Enter keeps it in the list
// below (the last one is `ans`). The keypad inserts where the cursor stands.
import { Group, SegmentedControl, TextInput, UnstyledButton } from "@mantine/core";
import { useRef, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import classes from "./calculator.module.css";
import { type Angle, CalcError, evaluate, formatResult } from "./expression";
import { CopyButton } from "./ResultList";
import { useStoredChoice } from "./useStoredChoice";

interface Entry {
  id: number;
  expression: string;
  value: number;
}

// What each key adds; "C" empties the line, "⌫" takes the sign before the cursor, "=" keeps.
const KEYS: { key: string; insert?: string; wide?: boolean; ink?: boolean }[] = [
  { key: "(" },
  { key: ")" },
  { key: "^" },
  { key: "√", insert: "√(" },
  { key: "ans", insert: "ans" },
  { key: "C" },
  { key: "7" },
  { key: "8" },
  { key: "9" },
  { key: "÷" },
  { key: "sin", insert: "sin(" },
  { key: "⌫" },
  { key: "4" },
  { key: "5" },
  { key: "6" },
  { key: "×" },
  { key: "cos", insert: "cos(" },
  { key: "!" },
  { key: "1" },
  { key: "2" },
  { key: "3" },
  { key: "−" },
  { key: "tan", insert: "tan(" },
  { key: "mod", insert: " mod " },
  { key: "0" },
  { key: "," },
  { key: "π" },
  { key: "+" },
  { key: "log", insert: "log(" },
  { key: "=", ink: true },
];

const ANGLES = ["deg", "rad"] as const;
const MAX_HISTORY = 50;

/** The message for an error, or null while there is nothing to say. */
export function errorText(
  error: unknown,
  t: (key: MessageKey, params?: Record<string, string>) => string,
): string | null {
  if (!(error instanceof CalcError)) return t("calculator.error.syntax");
  if (error.code === "empty") return null;
  if (error.code === "unknownName")
    return t("calculator.error.unknownName", { name: error.detail });
  return t(`calculator.error.${error.code}` as MessageKey);
}

export function ExpressionPanel() {
  const { t, language } = useI18n();
  const [input, setInput] = useState("");
  const [angle, setAngle] = useStoredChoice<Angle>("ui.calculator.angle", ANGLES, "deg");
  const [history, setHistory] = useState<Entry[]>([]);
  const field = useRef<HTMLInputElement>(null);
  const nextId = useRef(1);
  const ans = history[0]?.value ?? null;

  let value: number | null = null;
  let error: string | null = null;
  try {
    value = evaluate(input, { angle, ans });
  } catch (caught) {
    error = errorText(caught, t);
  }

  const keep = () => {
    if (value === null) return;
    const entry = { id: nextId.current++, expression: input.trim(), value };
    setHistory((list) => [entry, ...list].slice(0, MAX_HISTORY));
    setInput("");
  };

  /** Puts `text` where the cursor stands (over a selection) and the cursor behind it. */
  const insert = (text: string) => {
    const element = field.current;
    const start = element?.selectionStart ?? input.length;
    const end = element?.selectionEnd ?? input.length;
    setInput(input.slice(0, start) + text + input.slice(end));
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(start + text.length, start + text.length);
    });
  };

  const backspace = () => {
    const element = field.current;
    const start = element?.selectionStart ?? input.length;
    const end = element?.selectionEnd ?? input.length;
    const from = start === end ? Math.max(0, start - 1) : start;
    setInput(input.slice(0, from) + input.slice(end));
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(from, from);
    });
  };

  const press = (key: (typeof KEYS)[number]) => {
    if (key.key === "=") keep();
    else if (key.key === "C") setInput("");
    else if (key.key === "⌫") backspace();
    else insert(key.insert ?? key.key);
  };

  return (
    <div className={classes.panel}>
      <div className={classes.display}>
        <TextInput
          ref={field}
          value={input}
          onChange={(event) => setInput(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              keep();
            } else if (event.key === "Escape" && input) {
              event.preventDefault();
              setInput("");
            }
          }}
          label={t("calculator.expression")}
          placeholder={t("calculator.expressionPlaceholder")}
          autoComplete="off"
          spellCheck={false}
          classNames={{ input: classes.expressionInput }}
        />
        <output className={classes.live} aria-live="polite" data-testid="calculator-result">
          {value !== null ? (
            <>
              <span className={classes.liveEquals}>=</span> {formatResult(value, language)}
            </>
          ) : (
            error && <span className={classes.liveError}>{error}</span>
          )}
        </output>
      </div>

      <Group justify="space-between" align="center">
        <SegmentedControl
          size="xs"
          value={angle}
          onChange={(next) => setAngle(next as Angle)}
          data={[
            { value: "deg", label: t("calculator.angle.deg") },
            { value: "rad", label: t("calculator.angle.rad") },
          ]}
          aria-label={t("calculator.angle")}
        />
      </Group>

      <fieldset className={classes.keypadBox} aria-label={t("calculator.keypad")}>
        <div className={classes.keypad}>
          {KEYS.map((key) => (
            <UnstyledButton
              key={key.key}
              className={key.ink ? `${classes.key} ${classes.keyInk}` : classes.key}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => press(key)}
              aria-label={
                key.key === "C"
                  ? t("calculator.clear")
                  : key.key === "⌫"
                    ? t("calculator.backspace")
                    : key.key === "="
                      ? t("calculator.keep")
                      : undefined
              }
            >
              {key.key}
            </UnstyledButton>
          ))}
        </div>
      </fieldset>

      {history.length > 0 && (
        <section className={classes.section} aria-label={t("calculator.history")}>
          <Group justify="space-between">
            <h2 className={classes.heading}>{t("calculator.history")}</h2>
            <UnstyledButton className={classes.link} onClick={() => setHistory([])}>
              {t("calculator.historyClear")}
            </UnstyledButton>
          </Group>
          <ol className={classes.history}>
            {history.map((entry) => (
              <li key={entry.id} className={classes.historyRow}>
                <UnstyledButton
                  className={classes.historyExpression}
                  onClick={() => insert(entry.expression)}
                  title={t("calculator.historyInsert")}
                >
                  {entry.expression}
                </UnstyledButton>
                <UnstyledButton
                  className={classes.historyValue}
                  onClick={() => insert(formatResult(entry.value, language, true))}
                  title={t("calculator.historyInsert")}
                >
                  = {formatResult(entry.value, language)}
                </UnstyledButton>
                <CopyButton
                  text={formatResult(entry.value, language, true)}
                  label={entry.expression}
                />
              </li>
            ))}
          </ol>
        </section>
      )}

      <details className={classes.help}>
        <summary>{t("calculator.help.title")}</summary>
        <ul>
          <li>{t("calculator.help.basics")}</li>
          <li>{t("calculator.help.numbers")}</li>
          <li>{t("calculator.help.bits")}</li>
          <li>{t("calculator.help.functions")}</li>
          <li>{t("calculator.help.ans")}</li>
        </ul>
      </details>
    </div>
  );
}
