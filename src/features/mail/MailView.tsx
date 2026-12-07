// Mail (M26, docs/MAIL.md): accounts, receiving and sending. The passwords and the key of the
// mails kept here live in the password manager, so the area needs it unlocked; when it locks,
// the screen with every mail it showed is dropped.
import { useI18n } from "../../i18n/I18nProvider";
import { errorKey } from "../enigma/enigmaModel";
import { LockScreen } from "../enigma/LockScreen";
import { useVault } from "../enigma/useVault";
import { MailScreen } from "./MailScreen";
import classes from "./mail.module.css";

export function MailView({ active }: { active: boolean }) {
  const { t } = useI18n();
  const vault = useVault(active, { lockOnLeave: false });
  return (
    // Activity in the area counts as use of the vault (its idle lock, useVault.ts).
    <section
      className={classes.view}
      aria-label={t("mail.title")}
      onPointerDown={vault.touch}
      onKeyDown={vault.touch}
    >
      {vault.failure !== null && vault.status === null && (
        <p className={classes.problem} role="alert">
          {t(errorKey(vault.failure))}
        </p>
      )}
      {vault.status &&
        (vault.status.unlocked ? (
          <MailScreen vault={vault} />
        ) : (
          <div className={classes.locked}>
            <p className={classes.lockedHint}>
              {t(vault.status.exists ? "mail.locked.unlock" : "mail.locked.setup")}
            </p>
            <LockScreen vault={vault} />
          </div>
        ))}
    </section>
  );
}
