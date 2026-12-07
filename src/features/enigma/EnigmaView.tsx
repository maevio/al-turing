// ENIGMA, the password vault (M23, docs/ENIGMA.md): locked it shows only the master password
// field; unlocked, the entries. When it locks, everything it showed is dropped with the screen.
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./enigma.module.css";
import { errorKey } from "./enigmaModel";
import { LockScreen } from "./LockScreen";
import { useVault } from "./useVault";
import { VaultScreen } from "./VaultScreen";

export function EnigmaView({ active }: { active: boolean }) {
  const { t } = useI18n();
  const vault = useVault(active);
  return (
    // Activity anywhere in the area counts as use of the vault (the idle lock, useVault.ts).
    <section
      className={classes.view}
      aria-label={t("enigma.title")}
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
          <VaultScreen vault={vault} active={active} />
        ) : (
          <LockScreen vault={vault} />
        ))}
    </section>
  );
}
