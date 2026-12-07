// IPv6: an address (with prefix) shortened and written out, its network, range and size, its kind
// and reverse name; the interface ID from a MAC (EUI-64) and the smaller networks of a prefix.
import { TextInput } from "@mantine/core";
import { useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./calculator.module.css";
import {
  compress,
  eui64,
  expand,
  groupsOfValue,
  kindOf,
  MAX_LISTED,
  parseIpv6Network,
  parseMac,
  rangeOf,
  reverseName,
  splitInto,
} from "./ipv6";
import { CopyButton, ResultList, type ResultRow } from "./ResultList";

/** The 64-bit interface ID as the last four groups of an address, without leading zeros. */
function interfaceIdText(id: bigint): string {
  return groupsOfValue(id)
    .slice(4)
    .map((group) => group.toString(16))
    .join(":");
}

export function Ipv6Panel() {
  const { t, language } = useI18n();
  const [input, setInput] = useState("");
  const [macText, setMacText] = useState("");
  const [prefixText, setPrefixText] = useState("");
  const network = input.trim() ? parseIpv6Network(input) : null;
  const count = (value: bigint) => new Intl.NumberFormat(language).format(value);

  const rows: ResultRow[] = [];
  if (network) {
    const range = rangeOf(network);
    const cidr = `${compress(range.network)}/${network.prefix}`;
    const row = (label: string, value: string) => rows.push({ label, value, copy: value });
    row(t("calculator.ipv6.compressed"), compress(network.value));
    row(t("calculator.ipv6.expanded"), expand(network.value));
    row(t("calculator.ipv4.network"), cidr);
    row(t("calculator.ipv6.first"), compress(range.network));
    row(t("calculator.ipv6.last"), compress(range.last));
    rows.push({
      label: t("calculator.ipv6.total"),
      value: count(range.total),
      copy: range.total.toString(),
    });
    if (network.prefix <= 64) {
      const subnets = 1n << BigInt(64 - network.prefix);
      rows.push({
        label: t("calculator.ipv6.subnets64"),
        value: count(subnets),
        copy: subnets.toString(),
      });
    }
    rows.push({
      label: t("calculator.ipv4.kind"),
      value: t(`calculator.ipv6.kind.${kindOf(network.value)}`),
      text: true,
    });
    if (network.zone) row(t("calculator.ipv6.zone"), network.zone);
    row(t("calculator.ipv4.reverse"), reverseName(network.value));
  }

  const mac = macText.trim() ? parseMac(macText) : null;
  const id = mac === null ? null : eui64(mac);
  const macRows: ResultRow[] = [];
  if (id !== null) {
    const interfaceId = interfaceIdText(id);
    macRows.push({
      label: t("calculator.ipv6.interfaceId"),
      value: interfaceId,
      copy: interfaceId,
    });
    const linkLocal = compress((0xfe80n << 112n) | id);
    macRows.push({ label: t("calculator.ipv6.linkLocal"), value: linkLocal, copy: linkLocal });
    if (network && network.prefix <= 64) {
      const full = compress(rangeOf({ value: network.value, prefix: 64 }).network | id);
      macRows.push({ label: t("calculator.ipv6.withPrefix"), value: full, copy: full });
    }
  }

  const newPrefix = /^\/?\d{1,3}$/.test(prefixText.trim())
    ? Number(prefixText.trim().replace("/", ""))
    : null;
  const split = network && newPrefix !== null ? splitInto(network, newPrefix) : null;

  return (
    <div className={classes.panel}>
      <TextInput
        value={input}
        onChange={(event) => setInput(event.currentTarget.value)}
        label={t("calculator.ipv6.input")}
        placeholder="2001:db8:abcd:12::1/64"
        description={t("calculator.ipv6.inputHint")}
        autoComplete="off"
        spellCheck={false}
        classNames={{ input: classes.monoInput }}
        error={input.trim() && !network ? t("calculator.ipv6.invalid") : null}
      />
      {network && <ResultList rows={rows} label={t("calculator.results")} />}

      <section className={classes.section} aria-label={t("calculator.ipv6.eui64")}>
        <h2 className={classes.heading}>{t("calculator.ipv6.eui64")}</h2>
        <TextInput
          value={macText}
          onChange={(event) => setMacText(event.currentTarget.value)}
          label={t("calculator.ipv6.mac")}
          placeholder="00:1A:2B:3C:4D:5E"
          autoComplete="off"
          spellCheck={false}
          classNames={{ input: classes.monoInput }}
          error={macText.trim() && mac === null ? t("calculator.ipv6.invalidMac") : null}
        />
        {macRows.length > 0 && <ResultList rows={macRows} label={t("calculator.ipv6.eui64")} />}
      </section>

      {network && network.prefix < 128 && (
        <section className={classes.section} aria-label={t("calculator.ipv6.split")}>
          <h2 className={classes.heading}>{t("calculator.ipv6.split")}</h2>
          <TextInput
            value={prefixText}
            onChange={(event) => setPrefixText(event.currentTarget.value)}
            label={t("calculator.ipv6.newPrefix")}
            placeholder={String(Math.min(128, Math.max(network.prefix + 8, 64)))}
            inputMode="numeric"
            autoComplete="off"
            classNames={{ input: classes.monoInput }}
          />
          {newPrefix !== null && !split && (
            <p className={classes.error}>{t("calculator.subnets.impossible")}</p>
          )}
          {split && (
            <>
              <p className={classes.answer}>
                {t("calculator.ipv6.splitSummary", {
                  count: count(split.count),
                  prefix: split.prefix,
                })}
              </p>
              <ol className={classes.networkList}>
                {split.networks.map((start) => {
                  const text = `${compress(start)}/${split.prefix}`;
                  return (
                    <li key={start.toString()} className={classes.networkRow}>
                      <span className={classes.mono}>{text}</span>
                      <CopyButton text={text} label={text} />
                    </li>
                  );
                })}
              </ol>
              {split.count > BigInt(MAX_LISTED) && (
                <p className={classes.hint}>
                  {t("calculator.listCut", { shown: MAX_LISTED, count: count(split.count) })}
                </p>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
