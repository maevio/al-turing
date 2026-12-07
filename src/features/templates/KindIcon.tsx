// The kind of a template at a glance: block page or canvas.
import { FileText, PenLine } from "lucide-react";
import { useI18n } from "../../i18n/I18nProvider";
import type { PageKind } from "../workspace/tree";
import classes from "./templates.module.css";

export function KindIcon({ kind }: { kind: PageKind }) {
  const { t } = useI18n();
  const label = kind === "canvas" ? t("templates.kindCanvas") : t("templates.kindPage");
  const Icon = kind === "canvas" ? PenLine : FileText;
  return (
    <span role="img" aria-label={label} title={label} className={classes.kind}>
      <Icon size={14} aria-hidden />
    </span>
  );
}
