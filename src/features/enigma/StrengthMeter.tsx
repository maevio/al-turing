// How hard a password is to guess, as five squares of tape (M23-3, D-105): the more are written,
// the stronger. The estimate comes from the core (strength.rs) and is a hint, not a proof.
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./enigma.module.css";

const LEVELS = [0, 1, 2, 3, 4] as const;

export function StrengthMeter({ score }: { score: number | null }) {
  const { t } = useI18n();
  if (score === null) return null;
  const level = Math.min(4, Math.max(0, Math.round(score))) as (typeof LEVELS)[number];
  const label = t(`enigma.strength.${level}`);
  return (
    <span
      className={classes.strength}
      data-level={level}
      role="img"
      aria-label={t("enigma.strength.label", { level: label })}
    >
      <span className={classes.strengthSquares} aria-hidden>
        {LEVELS.map((step) => (
          <span
            key={step}
            className={classes.strengthSquare}
            data-on={step <= level || undefined}
          />
        ))}
      </span>
      <span className={classes.strengthText} aria-hidden>
        {label}
      </span>
    </span>
  );
}
