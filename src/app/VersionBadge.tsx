// The version in the middle of the status bar (D-114): product name and number, a mark on
// development builds, and on click the details someone needs to name this build exactly – with a
// button that copies them.
import { Button, Popover, UnstyledButton } from "@mantine/core";
import { Copy } from "lucide-react";
import { useState } from "react";
import { copyText } from "../features/links/deepLink";
import { useI18n } from "../i18n/I18nProvider";
import { useDateFormats } from "../ui/dateFormat";
import { showNotice } from "../ui/notice";
import { APP_VERSION, BUILD_DATE, buildDateText, IS_DEVELOPMENT, platformName } from "./buildInfo";
import classes from "./Layout.module.css";
import { PRODUCT_NAME } from "./product";
import { useAppInfo } from "./useAppInfo";

export function VersionBadge() {
  const { t, language } = useI18n();
  const { date: dateFormat } = useDateFormats();
  const info = useAppInfo();
  const [opened, setOpened] = useState(false);
  const edition = t(IS_DEVELOPMENT ? "version.development" : "version.release");
  const platform = platformName();
  const rows: [string, string][] = [
    [t("version.version"), APP_VERSION],
    [t("version.edition"), edition],
    [t("version.built"), buildDateText(language, BUILD_DATE, dateFormat)],
    ...(platform ? ([[t("version.platform"), platform]] as [string, string][]) : []),
    ...(info ? ([[t("version.core"), info.coreVersion]] as [string, string][]) : []),
  ];
  const plain = [PRODUCT_NAME, ...rows.map(([label, value]) => `${label}: ${value}`)].join("\n");

  const copy = () => {
    copyText(plain).then(
      () => showNotice(t("version.copied")),
      () => showNotice(t("version.copyFailed")),
    );
  };

  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      position="top"
      shadow="md"
      withArrow
      trapFocus
      returnFocus
    >
      <Popover.Target>
        <UnstyledButton
          className={classes.version}
          aria-label={t("version.label", { version: APP_VERSION })}
          aria-expanded={opened}
          onClick={() => setOpened((open) => !open)}
        >
          <span className={classes.versionName}>{PRODUCT_NAME}</span>
          <span className={classes.versionNumber}>{APP_VERSION}</span>
          {IS_DEVELOPMENT && <span className={classes.versionEdition}>{t("version.dev")}</span>}
        </UnstyledButton>
      </Popover.Target>
      <Popover.Dropdown className={classes.versionCard}>
        <p className={classes.versionTitle}>{PRODUCT_NAME}</p>
        <dl className={classes.versionRows} aria-label={t("version.details")}>
          {rows.map(([label, value]) => (
            <div key={label} className={classes.versionRow}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <Button
          variant="default"
          size="xs"
          fullWidth
          leftSection={<Copy size={13} />}
          onClick={copy}
        >
          {t("version.copy")}
        </Button>
      </Popover.Dropdown>
    </Popover>
  );
}
