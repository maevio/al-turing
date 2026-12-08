// About the app (M11-2, D-87): its version, and everything of others it ships with their license texts.
// Its own license comes first, with what the GPL asks an interactive program to show (D-143): the
// copyright, the license, the missing warranty and where the license text and the source are.
// The version is the app's own from package.json (D-114), the one the status bar shows: it stands at
// once, also in web mode, where no real core answers. The list is a module of its own (about 1 MB),
// loaded only when this tab opens.
import { Button, Code, Group, Loader, Stack, Text, TextInput, UnstyledButton } from "@mantine/core";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { APP_VERSION } from "../../app/buildInfo";
import { PRODUCT_NAME } from "../../app/product";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./AboutSection.module.css";

type Notices = typeof import("virtual:third-party-notices").default;

/** Enough to find one by scrolling; the search finds the rest. */
const SHOWN_AT_ONCE = 150;

export function AboutSection() {
  const { t } = useI18n();
  const [notices, setNotices] = useState<Notices | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(SHOWN_AT_ONCE);

  useEffect(() => {
    import("virtual:third-party-notices").then(
      (module) => setNotices(module.default),
      (failure: unknown) =>
        setError(String((failure as { message?: unknown })?.message ?? failure)),
    );
  }, []);

  const needle = query.trim().toLowerCase();
  const matching = (notices?.packages ?? []).filter(
    (pkg) =>
      !needle ||
      pkg.name.toLowerCase().includes(needle) ||
      pkg.license.toLowerCase().includes(needle),
  );

  return (
    <Stack gap="sm">
      <Text fw={600}>
        {PRODUCT_NAME} {APP_VERSION}
      </Text>
      <Text size="sm">{t("about.rights")}</Text>
      <Text size="sm">{t("about.license")}</Text>
      <Text size="sm">{t("about.thirdPartyIntro")}</Text>
      {error && (
        <Text size="sm" c="var(--bw-danger)" role="alert">
          {t("about.loadError", { message: error })}
        </Text>
      )}
      {!notices && !error && <Loader size="sm" aria-label={t("about.loading")} />}
      {notices && (
        <>
          <TextInput
            size="xs"
            label={t("about.search")}
            description={t("about.count", { count: notices.packages.length })}
            value={query}
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              setShown(SHOWN_AT_ONCE);
            }}
          />
          <ul className={classes.list} aria-label={t("about.thirdParty")}>
            {matching.slice(0, shown).map((pkg) => {
              const key = `${pkg.kind}:${pkg.name}@${pkg.version}`;
              const expanded = open === key;
              return (
                <li key={key}>
                  <UnstyledButton
                    className={classes.row}
                    aria-expanded={expanded}
                    onClick={() => setOpen(expanded ? null : key)}
                  >
                    {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    <span className={classes.name}>{pkg.name}</span>
                    <span className={classes.meta}>
                      {pkg.version} · {pkg.license}
                    </span>
                  </UnstyledButton>
                  {expanded && (
                    <Stack gap="xs" className={classes.texts}>
                      {pkg.source && (
                        <Text size="xs">{t("about.source", { address: pkg.source })}</Text>
                      )}
                      {pkg.standardText && <Text size="xs">{t("about.standardText")}</Text>}
                      {pkg.texts.map((at) => (
                        <Code block key={at} className={classes.text}>
                          {notices.texts[at]}
                        </Code>
                      ))}
                    </Stack>
                  )}
                </li>
              );
            })}
          </ul>
          {matching.length > shown && (
            <Group>
              <Button variant="subtle" size="xs" onClick={() => setShown(shown + SHOWN_AT_ONCE)}>
                {t("about.more", { count: matching.length - shown })}
              </Button>
            </Group>
          )}
        </>
      )}
    </Stack>
  );
}
