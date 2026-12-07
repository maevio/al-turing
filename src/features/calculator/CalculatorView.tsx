// The calculator (M24, D-113): arithmetic plus the tools of everyday IT work in tabs: number
// systems, IPv4, subnetting, IPv6 and data units. Everything is computed here, nothing is stored
// but the open tab and a few choices of this device.
import { Tabs } from "@mantine/core";
import { useI18n } from "../../i18n/I18nProvider";
import { BasesPanel } from "./BasesPanel";
import classes from "./calculator.module.css";
import { ExpressionPanel } from "./ExpressionPanel";
import { Ipv4Panel } from "./Ipv4Panel";
import { Ipv6Panel } from "./Ipv6Panel";
import { SubnetPanel } from "./SubnetPanel";
import { UnitsPanel } from "./UnitsPanel";
import { useStoredChoice } from "./useStoredChoice";

const TABS = ["calc", "bases", "ipv4", "subnets", "ipv6", "units"] as const;
type Tab = (typeof TABS)[number];

export function CalculatorView() {
  const { t } = useI18n();
  const [tab, setTab] = useStoredChoice<Tab>("ui.calculator.tab", TABS, "calc");
  return (
    <section className={classes.view} aria-label={t("calculator.title")}>
      <header>
        <h1 className={classes.title}>{t("calculator.title")}</h1>
        <p className={classes.hint}>{t("calculator.hint")}</p>
      </header>
      <Tabs value={tab} onChange={(next) => next && setTab(next as Tab)}>
        <Tabs.List>
          {TABS.map((value) => (
            <Tabs.Tab key={value} value={value}>
              {t(`calculator.tab.${value}`)}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <Tabs.Panel value="calc" pt="lg">
          <ExpressionPanel />
        </Tabs.Panel>
        <Tabs.Panel value="bases" pt="lg">
          <BasesPanel />
        </Tabs.Panel>
        <Tabs.Panel value="ipv4" pt="lg">
          <Ipv4Panel />
        </Tabs.Panel>
        <Tabs.Panel value="subnets" pt="lg">
          <SubnetPanel />
        </Tabs.Panel>
        <Tabs.Panel value="ipv6" pt="lg">
          <Ipv6Panel />
        </Tabs.Panel>
        <Tabs.Panel value="units" pt="lg">
          <UnitsPanel />
        </Tabs.Panel>
      </Tabs>
    </section>
  );
}
