// IPv4: an address with prefix or mask, everything about its network, the bits with the network
// part marked, and whether another address lies in that network.
import { TextInput } from "@mantine/core";
import { useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./calculator.module.css";
import {
  binaryOf,
  classOf,
  contains,
  formatIpv4,
  hexOf,
  kindOf,
  maskOf,
  parseIpv4,
  parseNetwork,
  reverseName,
  subnetOf,
} from "./ipv4";
import { ResultList, type ResultRow } from "./ResultList";

/** Dotted bits with the first `prefix` of them marked as the network part. */
export function NetworkBits({ value, prefix }: { value: number; prefix: number }) {
  const bits = binaryOf(value).replaceAll(".", "");
  const octets = [0, 1, 2, 3].map((octet) => bits.slice(octet * 8, octet * 8 + 8));
  return (
    <span className={classes.bits}>
      {octets.map((octet, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the four octets never move.
        <span key={index}>
          {index > 0 && (
            <>
              .<wbr />
            </>
          )}
          {[...octet].map((bit, offset) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: bit positions never move.
              key={offset}
              className={index * 8 + offset < prefix ? classes.netBit : classes.hostBit}
            >
              {bit}
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}

export function Ipv4Panel() {
  const { t, language } = useI18n();
  const [input, setInput] = useState("");
  const [probe, setProbe] = useState("");
  const network = input.trim() ? parseNetwork(input) : null;
  const count = (value: number) => new Intl.NumberFormat(language).format(value);

  const rows: ResultRow[] = [];
  if (network) {
    const subnet = subnetOf(network);
    const mask = maskOf(network.prefix);
    const cidr = `${formatIpv4(subnet.network)}/${network.prefix}`;
    const ip = (label: string, value: number | null) =>
      rows.push(
        value === null
          ? { label, value: t("calculator.ipv4.none"), text: true }
          : { label, value: formatIpv4(value), copy: formatIpv4(value) },
      );
    rows.push({ label: t("calculator.ipv4.network"), value: cidr, copy: cidr });
    ip(t("calculator.ipv4.firstHost"), subnet.firstHost);
    ip(t("calculator.ipv4.lastHost"), subnet.lastHost);
    ip(t("calculator.ipv4.broadcast"), subnet.broadcast);
    rows.push({
      label: t("calculator.ipv4.hosts"),
      value: count(subnet.hosts),
      copy: String(subnet.hosts),
    });
    rows.push({
      label: t("calculator.ipv4.total"),
      value: count(subnet.total),
      copy: String(subnet.total),
    });
    ip(t("calculator.ipv4.mask"), mask);
    rows.push({
      label: t("calculator.ipv4.prefix"),
      value: `/${network.prefix}`,
      copy: `/${network.prefix}`,
    });
    ip(t("calculator.ipv4.wildcard"), ~mask >>> 0);
    rows.push({
      label: t("calculator.ipv4.class"),
      value: t("calculator.ipv4.classValue", { class: classOf(network.address) }),
      text: true,
    });
    rows.push({
      label: t("calculator.ipv4.kind"),
      value: t(`calculator.ipv4.kind.${kindOf(network.address)}`),
      text: true,
    });
    rows.push({
      label: t("calculator.ipv4.binaryAddress"),
      value: <NetworkBits value={network.address} prefix={network.prefix} />,
      copy: binaryOf(network.address),
    });
    rows.push({
      label: t("calculator.ipv4.binaryMask"),
      value: <NetworkBits value={mask} prefix={network.prefix} />,
      copy: binaryOf(mask),
    });
    rows.push({
      label: t("calculator.ipv4.hex"),
      value: hexOf(network.address),
      copy: hexOf(network.address),
    });
    rows.push({
      label: t("calculator.ipv4.decimal"),
      value: count(network.address),
      copy: String(network.address),
    });
    rows.push({
      label: t("calculator.ipv4.reverse"),
      value: reverseName(network.address),
      copy: reverseName(network.address),
    });
  }

  const probeAddress = probe.trim() ? parseIpv4(probe) : null;

  return (
    <div className={classes.panel}>
      <TextInput
        value={input}
        onChange={(event) => setInput(event.currentTarget.value)}
        label={t("calculator.ipv4.input")}
        placeholder="192.168.10.37/26"
        description={t("calculator.ipv4.inputHint")}
        autoComplete="off"
        spellCheck={false}
        classNames={{ input: classes.monoInput }}
        error={input.trim() && !network ? t("calculator.ipv4.invalid") : null}
      />
      {network && (
        <>
          <ResultList rows={rows} label={t("calculator.results")} />
          <p className={classes.legend}>
            <span className={classes.netBit}>{t("calculator.ipv4.legendNet")}</span>
            <span className={classes.hostBit}>{t("calculator.ipv4.legendHost")}</span>
          </p>
          <section className={classes.section} aria-label={t("calculator.ipv4.contains")}>
            <h2 className={classes.heading}>{t("calculator.ipv4.contains")}</h2>
            <TextInput
              value={probe}
              onChange={(event) => setProbe(event.currentTarget.value)}
              label={t("calculator.ipv4.probe")}
              placeholder="192.168.10.50"
              autoComplete="off"
              spellCheck={false}
              classNames={{ input: classes.monoInput }}
              error={
                probe.trim() && probeAddress === null ? t("calculator.ipv4.invalidAddress") : null
              }
            />
            {probeAddress !== null && (
              <p className={classes.answer} data-testid="calculator-contains">
                {contains(network, probeAddress)
                  ? t("calculator.ipv4.inside", {
                      network: `${formatIpv4(subnetOf(network).network)}/${network.prefix}`,
                    })
                  : t("calculator.ipv4.outside", {
                      network: `${formatIpv4(subnetOf(network).network)}/${network.prefix}`,
                    })}
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
