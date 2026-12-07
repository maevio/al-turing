// The one-time code of an entry (M23-3): made in the core, shown with the seconds it still
// holds, asked for again when it runs out.
import { ActionIcon, Tooltip } from "@mantine/core";
import { Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { type TotpCode as Code, enigmaTotp } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./enigma.module.css";
import { groupCode } from "./enigmaModel";

interface Props {
  entryId: string;
  onCopy: () => void;
  onFailure: (error: unknown) => void;
}

export function TotpCode({ entryId, onCopy, onFailure }: Props) {
  const { t } = useI18n();
  const [code, setCode] = useState<Code | null>(null);
  const [left, setLeft] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: asked again per entry only.
  useEffect(() => {
    let live = true;
    let until = 0;
    const load = () =>
      enigmaTotp(entryId).then((next) => {
        if (!live) return;
        until = Date.now() + next.secondsLeft * 1000;
        setCode(next);
        setLeft(next.secondsLeft);
      }, onFailure);
    void load();
    const timer = setInterval(() => {
      const seconds = Math.ceil((until - Date.now()) / 1000);
      if (seconds <= 0) void load();
      else setLeft(seconds);
    }, 1000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [entryId]);

  if (!code) return null;
  return (
    <span className={classes.totp}>
      <span className={classes.totpCode}>{groupCode(code.code)}</span>
      <span className={classes.totpLeft} data-soon={left <= 5 || undefined}>
        {t("enigma.totp.left", { seconds: left })}
      </span>
      <Tooltip label={t("enigma.copy.totp")}>
        <ActionIcon variant="subtle" aria-label={t("enigma.copy.totp")} onClick={onCopy}>
          <Copy size={16} />
        </ActionIcon>
      </Tooltip>
    </span>
  );
}
