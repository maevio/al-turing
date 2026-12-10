// Read-only pages (ED-40, D-144): a protected page keeps its content and title until the protection is
// lifted in its menu. The badge above it opens the page for editing for as long as it stays on screen;
// leaving the page, or switching the protection on again, protects it once more.
import { Button, Tooltip } from "@mantine/core";
import { Lock, LockOpen } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import type { PageRecord } from "./tree";

export interface Protection {
  /** True while nothing may change the page's content and title. */
  locked: boolean;
  /** The badge for the bar above the page; nothing for a page without protection. */
  badge: ReactNode;
}

/** Kinds of pages that can be protected so far; collections follow later. */
export const canProtect = (page: PageRecord) => page.kind !== "database" && !page.template;

export function useProtection(page: PageRecord, active: boolean): Protection {
  const { t } = useI18n();
  const [opened, setOpened] = useState(false);
  const protectedPage = page.readOnly === true && canProtect(page);
  useEffect(() => {
    if (!active || protectedPage) setOpened(false);
  }, [active, protectedPage]);
  if (!protectedPage) return { locked: false, badge: null };
  return {
    locked: !opened,
    badge: (
      <Tooltip label={opened ? t("readOnly.protectAgain") : t("readOnly.editTemporarily")}>
        <Button
          size="compact-sm"
          variant={opened ? "light" : "default"}
          leftSection={opened ? <LockOpen size={14} /> : <Lock size={14} />}
          onClick={() => setOpened(!opened)}
        >
          {opened ? t("readOnly.opened") : t("readOnly.badge")}
        </Button>
      </Tooltip>
    ),
  };
}
