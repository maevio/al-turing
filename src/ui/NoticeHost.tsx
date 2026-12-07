// Where notices of src/ui/notice.ts appear: one at a time, bottom centre, above the status bar.
import { useI18n } from "../i18n/I18nProvider";
import classes from "./NoticeHost.module.css";
import { useNotice } from "./notice";

export function NoticeHost() {
  const { t } = useI18n();
  const notice = useNotice();
  return (
    <div className={classes.host} role="status" aria-live="polite" aria-label={t("notice.label")}>
      {notice && (
        <p key={notice.id} className={classes.notice}>
          {notice.text}
        </p>
      )}
    </div>
  );
}
