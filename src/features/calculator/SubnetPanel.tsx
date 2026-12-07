// Subnetting: a network split into equal subnets (by count, hosts or prefix), VLSM for named needs,
// networks summed up to one route, and the table of all prefixes.
import { SegmentedControl, Table, Textarea, TextInput } from "@mantine/core";
import { useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./calculator.module.css";
import {
  formatIpv4,
  MAX_LISTED,
  maskOf,
  type Network,
  parseNeeds,
  parseNetwork,
  prefixTable,
  type Split,
  type Subnet,
  splitByHosts,
  splitBySubnets,
  splitInto,
  summarize,
  vlsm,
} from "./ipv4";
import { CopyButton } from "./ResultList";
import { useStoredChoice } from "./useStoredChoice";

const MODES = ["subnets", "hosts", "prefix"] as const;
type Mode = (typeof MODES)[number];

function wholeNumber(text: string): number | null {
  const trimmed = text.trim();
  return /^\d{1,10}$/.test(trimmed) ? Number(trimmed) : null;
}

function split(network: Network, mode: Mode, amount: number): Split | null {
  if (mode === "subnets") return splitBySubnets(network, amount);
  if (mode === "hosts") return splitByHosts(network, amount);
  return splitInto(network, amount);
}

function cidr(subnet: Subnet): string {
  return `${formatIpv4(subnet.network)}/${subnet.prefix}`;
}

function SubnetTable({ subnets }: { subnets: Subnet[] }) {
  const { t, language } = useI18n();
  const count = (value: number) => new Intl.NumberFormat(language).format(value);
  return (
    <div className={classes.tableWrap}>
      <Table striped withTableBorder className={classes.table}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>#</Table.Th>
            <Table.Th>{t("calculator.ipv4.network")}</Table.Th>
            <Table.Th>{t("calculator.ipv4.firstHost")}</Table.Th>
            <Table.Th>{t("calculator.ipv4.lastHost")}</Table.Th>
            <Table.Th>{t("calculator.ipv4.broadcast")}</Table.Th>
            <Table.Th>{t("calculator.ipv4.hosts")}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {subnets.map((subnet, index) => (
            <Table.Tr key={subnet.network}>
              <Table.Td>{index + 1}</Table.Td>
              <Table.Td className={classes.cellMono}>{cidr(subnet)}</Table.Td>
              <Table.Td className={classes.cellMono}>{formatIpv4(subnet.firstHost)}</Table.Td>
              <Table.Td className={classes.cellMono}>{formatIpv4(subnet.lastHost)}</Table.Td>
              <Table.Td className={classes.cellMono}>
                {subnet.broadcast === null ? "–" : formatIpv4(subnet.broadcast)}
              </Table.Td>
              <Table.Td className={classes.cellNumber}>{count(subnet.hosts)}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </div>
  );
}

function SplitSection() {
  const { t, language } = useI18n();
  const [input, setInput] = useState("");
  const [amountText, setAmountText] = useState("");
  const [mode, setMode] = useStoredChoice<Mode>("ui.calculator.splitMode", MODES, "subnets");
  const network = input.trim() ? parseNetwork(input) : null;
  const amount = wholeNumber(amountText);
  const result = network && amount !== null ? split(network, mode, amount) : null;
  const count = (value: number) => new Intl.NumberFormat(language).format(value);
  const first = result?.subnets[0];

  return (
    <section className={classes.section} aria-label={t("calculator.subnets.split")}>
      <h2 className={classes.heading}>{t("calculator.subnets.split")}</h2>
      <div className={classes.inputRow}>
        <TextInput
          className={classes.grow}
          value={input}
          onChange={(event) => setInput(event.currentTarget.value)}
          label={t("calculator.subnets.network")}
          placeholder="10.0.0.0/24"
          autoComplete="off"
          spellCheck={false}
          classNames={{ input: classes.monoInput }}
          error={input.trim() && !network ? t("calculator.ipv4.invalid") : null}
        />
        <TextInput
          value={amountText}
          onChange={(event) => setAmountText(event.currentTarget.value)}
          label={t(`calculator.subnets.amount.${mode}`)}
          placeholder={mode === "prefix" ? "27" : mode === "hosts" ? "50" : "4"}
          inputMode="numeric"
          autoComplete="off"
          classNames={{ input: classes.monoInput }}
        />
      </div>
      <SegmentedControl
        value={mode}
        onChange={(next) => setMode(next as Mode)}
        aria-label={t("calculator.subnets.mode")}
        data={MODES.map((value) => ({ value, label: t(`calculator.subnets.mode.${value}`) }))}
      />
      {network && amount !== null && !result && (
        <p className={classes.error}>{t("calculator.subnets.impossible")}</p>
      )}
      {result && first && (
        <>
          <p className={classes.answer} data-testid="calculator-split">
            {t("calculator.subnets.summary", {
              count: count(result.count),
              prefix: result.prefix,
              mask: formatIpv4(maskOf(result.prefix)),
              hosts: count(first.hosts),
            })}
          </p>
          <SubnetTable subnets={result.subnets} />
          {result.count > MAX_LISTED && (
            <p className={classes.hint}>
              {t("calculator.listCut", { shown: MAX_LISTED, count: count(result.count) })}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function VlsmSection() {
  const { t, language } = useI18n();
  const [input, setInput] = useState("");
  const [needsText, setNeedsText] = useState("");
  const network = input.trim() ? parseNetwork(input) : null;
  const needs = needsText.trim() ? parseNeeds(needsText) : null;
  const result = network && needs ? vlsm(network, needs) : null;
  const count = (value: number) => new Intl.NumberFormat(language).format(value);

  return (
    <section className={classes.section} aria-label={t("calculator.vlsm.title")}>
      <h2 className={classes.heading}>{t("calculator.vlsm.title")}</h2>
      <p className={classes.hint}>{t("calculator.vlsm.hint")}</p>
      <div className={classes.inputRow}>
        <TextInput
          className={classes.grow}
          value={input}
          onChange={(event) => setInput(event.currentTarget.value)}
          label={t("calculator.subnets.network")}
          placeholder="192.168.0.0/24"
          autoComplete="off"
          spellCheck={false}
          classNames={{ input: classes.monoInput }}
          error={input.trim() && !network ? t("calculator.ipv4.invalid") : null}
        />
        <Textarea
          className={classes.grow}
          value={needsText}
          onChange={(event) => setNeedsText(event.currentTarget.value)}
          label={t("calculator.vlsm.needs")}
          placeholder={t("calculator.vlsm.placeholder")}
          autosize
          minRows={3}
          spellCheck={false}
          error={needsText.trim() && !needs ? t("calculator.vlsm.invalid") : null}
        />
      </div>
      {result?.kind === "tooSmall" && (
        <p className={classes.error}>{t("calculator.vlsm.tooSmall", { name: result.name })}</p>
      )}
      {result?.kind === "ok" && (
        <>
          <div className={classes.tableWrap}>
            <Table striped withTableBorder className={classes.table} data-testid="calculator-vlsm">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>{t("calculator.vlsm.name")}</Table.Th>
                  <Table.Th>{t("calculator.vlsm.wanted")}</Table.Th>
                  <Table.Th>{t("calculator.ipv4.network")}</Table.Th>
                  <Table.Th>{t("calculator.ipv4.mask")}</Table.Th>
                  <Table.Th>{t("calculator.ipv4.firstHost")}</Table.Th>
                  <Table.Th>{t("calculator.ipv4.lastHost")}</Table.Th>
                  <Table.Th>{t("calculator.ipv4.broadcast")}</Table.Th>
                  <Table.Th>{t("calculator.ipv4.hosts")}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {result.allocations.map(({ name, hosts, subnet }) => (
                  <Table.Tr key={subnet.network}>
                    <Table.Td>{name}</Table.Td>
                    <Table.Td className={classes.cellNumber}>{count(hosts)}</Table.Td>
                    <Table.Td className={classes.cellMono}>{cidr(subnet)}</Table.Td>
                    <Table.Td className={classes.cellMono}>
                      {formatIpv4(maskOf(subnet.prefix))}
                    </Table.Td>
                    <Table.Td className={classes.cellMono}>{formatIpv4(subnet.firstHost)}</Table.Td>
                    <Table.Td className={classes.cellMono}>{formatIpv4(subnet.lastHost)}</Table.Td>
                    <Table.Td className={classes.cellMono}>
                      {subnet.broadcast === null ? "–" : formatIpv4(subnet.broadcast)}
                    </Table.Td>
                    <Table.Td className={classes.cellNumber}>{count(subnet.hosts)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </div>
          <p className={classes.hint}>{t("calculator.vlsm.free", { count: count(result.free) })}</p>
        </>
      )}
    </section>
  );
}

function SummarySection() {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const lines = text.split("\n").filter((line) => line.trim());
  const networks = lines.map((line) => parseNetwork(line));
  const valid = networks.every((network) => network !== null);
  const result = lines.length > 0 && valid ? summarize(networks as Network[]) : null;
  const shown = result ? `${formatIpv4(result.network.address)}/${result.network.prefix}` : "";

  return (
    <section className={classes.section} aria-label={t("calculator.summary.title")}>
      <h2 className={classes.heading}>{t("calculator.summary.title")}</h2>
      <Textarea
        value={text}
        onChange={(event) => setText(event.currentTarget.value)}
        label={t("calculator.summary.networks")}
        placeholder={"172.16.4.0/24\n172.16.5.0/24\n172.16.6.0/24\n172.16.7.0/24"}
        autosize
        minRows={3}
        spellCheck={false}
        classNames={{ input: classes.monoInput }}
        error={lines.length > 0 && !valid ? t("calculator.summary.invalid") : null}
      />
      {result && (
        <p className={classes.answer} data-testid="calculator-summary">
          <span className={classes.mono}>{shown}</span>
          <CopyButton text={shown} label={t("calculator.summary.title")} />
          <span className={classes.hint}>
            {result.exact ? t("calculator.summary.exact") : t("calculator.summary.wider")}
          </span>
        </p>
      )}
    </section>
  );
}

function PrefixTable() {
  const { t, language } = useI18n();
  const count = (value: number) => new Intl.NumberFormat(language).format(value);
  return (
    <details className={classes.help}>
      <summary>{t("calculator.prefixTable")}</summary>
      <div className={classes.tableWrap}>
        <Table striped withTableBorder className={classes.table}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t("calculator.ipv4.prefix")}</Table.Th>
              <Table.Th>{t("calculator.ipv4.mask")}</Table.Th>
              <Table.Th>{t("calculator.ipv4.wildcard")}</Table.Th>
              <Table.Th>{t("calculator.ipv4.total")}</Table.Th>
              <Table.Th>{t("calculator.ipv4.hosts")}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {prefixTable().map((row) => (
              <Table.Tr key={row.prefix}>
                <Table.Td className={classes.cellMono}>/{row.prefix}</Table.Td>
                <Table.Td className={classes.cellMono}>{formatIpv4(row.mask)}</Table.Td>
                <Table.Td className={classes.cellMono}>{formatIpv4(row.wildcard)}</Table.Td>
                <Table.Td className={classes.cellNumber}>{count(row.total)}</Table.Td>
                <Table.Td className={classes.cellNumber}>{count(row.hosts)}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </div>
    </details>
  );
}

export function SubnetPanel() {
  return (
    <div className={classes.panel}>
      <SplitSection />
      <VlsmSection />
      <SummarySection />
      <PrefixTable />
    </div>
  );
}
