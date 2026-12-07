// The results of a calculator tool: a label, the value and a button that copies it.
import { ActionIcon, Tooltip } from "@mantine/core";
import { Copy } from "lucide-react";
import type { ReactNode } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { showNotice } from "../../ui/notice";
import { copyText } from "../links/deepLink";
import classes from "./calculator.module.css";

export interface ResultRow {
  label: string;
  /** What is shown; text, or e.g. bits with the network part marked. */
  value: ReactNode;
  /** What is copied; without it nothing can be copied. */
  copy?: string;
  /** Running text instead of digits. */
  text?: boolean;
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useI18n();
  const name = t("calculator.copy", { name: label });
  return (
    <Tooltip label={name}>
      <ActionIcon
        variant="subtle"
        size="sm"
        aria-label={name}
        onClick={() => {
          void copyText(text).then(
            () => showNotice(t("calculator.copied")),
            () => showNotice(t("calculator.copyFailed")),
          );
        }}
      >
        <Copy size={14} />
      </ActionIcon>
    </Tooltip>
  );
}

export function ResultList({ rows, label }: { rows: ResultRow[]; label: string }) {
  return (
    <dl className={classes.results} aria-label={label}>
      {rows.map((row) => (
        <div key={row.label} className={classes.result}>
          <dt className={classes.resultLabel}>{row.label}</dt>
          <dd className={row.text ? classes.resultText : classes.resultValue}>{row.value}</dd>
          <div className={classes.resultCopy}>
            {row.copy !== undefined && <CopyButton text={row.copy} label={row.label} />}
          </div>
        </div>
      ))}
    </dl>
  );
}
