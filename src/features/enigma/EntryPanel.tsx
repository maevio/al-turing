// An opened entry (M23-3): its fields with copy buttons; the password stays covered until it is
// asked for and is covered again by itself. Copying goes through Rust, never through this view.
import { ActionIcon, Button, Group, Text, Tooltip } from "@mantine/core";
import {
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Pencil,
  RotateCcw,
  Star,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  enigmaEntry,
  enigmaReveal,
  openExternal,
  type VaultCopyField,
  type VaultEntryDetail,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { formatMoment, useDateFormats } from "../../ui/dateFormat";
import classes from "./enigma.module.css";
import { isOld, isWeak, openableUrl } from "./enigmaModel";
import { StrengthMeter } from "./StrengthMeter";
import { TotpCode } from "./TotpCode";

/** A shown password is covered again after this time. */
const COVER_AFTER_MS = 30_000;

interface Props {
  entryId: string;
  /** Changes when the entry was saved, so it is read again. */
  version: number;
  onCopy: (field: VaultCopyField) => void;
  onEdit: (entry: VaultEntryDetail) => void;
  onTrash: (trashed: boolean) => void;
  onPurge: (entry: VaultEntryDetail) => void;
  onFailure: (error: unknown) => void;
}

export function EntryPanel({
  entryId,
  version,
  onCopy,
  onEdit,
  onTrash,
  onPurge,
  onFailure,
}: Props) {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const [entry, setEntry] = useState<VaultEntryDetail | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  /** Earlier passwords shown, by their place in the history. */
  const [shownOld, setShownOld] = useState<Record<number, string>>({});

  // biome-ignore lint/correctness/useExhaustiveDependencies: read again per entry and save.
  useEffect(() => {
    let live = true;
    setShown(null);
    setShownOld({});
    enigmaEntry(entryId).then((detail) => live && setEntry(detail), onFailure);
    return () => {
      live = false;
    };
  }, [entryId, version]);

  useEffect(() => {
    if (shown === null && Object.keys(shownOld).length === 0) return;
    const timer = setTimeout(() => {
      setShown(null);
      setShownOld({});
    }, COVER_AFTER_MS);
    return () => clearTimeout(timer);
  }, [shown, shownOld]);

  if (!entry || entry.id !== entryId) return null;
  const date = (ms: number) => formatMoment(ms, language, formats);
  const link = openableUrl(entry.url);
  const toggle = () => {
    if (shown !== null) setShown(null);
    else void enigmaReveal(entry.id).then(setShown, onFailure);
  };
  const toggleOld = (index: number) => {
    if (index in shownOld) {
      setShownOld(({ [index]: _hidden, ...rest }) => rest);
    } else {
      void enigmaReveal(entry.id, index).then(
        (password) => setShownOld((current) => ({ ...current, [index]: password })),
        onFailure,
      );
    }
  };
  const trashed = entry.deletedAt !== null;
  const warnings = [
    isWeak(entry) && t("enigma.warn.weak"),
    entry.reused && t("enigma.warn.reused"),
    isOld(entry, Date.now()) && t("enigma.warn.old"),
  ].filter((text): text is string => Boolean(text));

  return (
    <article className={classes.panel} aria-label={entry.title}>
      <header className={classes.panelHead}>
        <h2 className={classes.panelTitle}>
          {entry.favorite && (
            <Star size={16} className={classes.star} aria-label={t("enigma.field.favorite")} />
          )}
          {entry.title}
        </h2>
        <Group gap="xs">
          {trashed ? (
            <>
              <Button
                variant="default"
                size="xs"
                leftSection={<RotateCcw size={14} />}
                onClick={() => onTrash(false)}
              >
                {t("enigma.entry.restore")}
              </Button>
              <Button
                color="red"
                variant="light"
                size="xs"
                leftSection={<Trash2 size={14} />}
                onClick={() => onPurge(entry)}
              >
                {t("enigma.entry.purge")}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="default"
                size="xs"
                leftSection={<Pencil size={14} />}
                onClick={() => onEdit(entry)}
              >
                {t("enigma.entry.edit")}
              </Button>
              <Tooltip label={t("enigma.entry.trash")}>
                <ActionIcon
                  variant="subtle"
                  color="red"
                  aria-label={t("enigma.entry.trash")}
                  onClick={() => onTrash(true)}
                >
                  <Trash2 size={16} />
                </ActionIcon>
              </Tooltip>
            </>
          )}
        </Group>
      </header>

      {warnings.length > 0 && !trashed && (
        <ul className={classes.warnings}>
          {warnings.map((warning) => (
            <li key={warning}>
              <TriangleAlert size={14} aria-hidden />
              {warning}
            </li>
          ))}
        </ul>
      )}

      <dl className={classes.fields}>
        {entry.username && (
          <div className={classes.field}>
            <dt>{t("enigma.field.username")}</dt>
            <dd>
              <span className={classes.value}>{entry.username}</span>
              <Tooltip label={t("enigma.copy.username")}>
                <ActionIcon
                  variant="subtle"
                  aria-label={t("enigma.copy.username")}
                  onClick={() => onCopy("username")}
                >
                  <Copy size={16} />
                </ActionIcon>
              </Tooltip>
            </dd>
          </div>
        )}
        {entry.strength !== null && (
          <div className={classes.field}>
            <dt>{t("enigma.field.password")}</dt>
            <dd>
              <span
                className={`${classes.value} ${classes.secret}`}
                data-shown={shown !== null || undefined}
              >
                {shown ?? "••••••••••••"}
              </span>
              <Tooltip label={shown === null ? t("enigma.entry.show") : t("enigma.entry.hide")}>
                <ActionIcon
                  variant="subtle"
                  aria-label={shown === null ? t("enigma.entry.show") : t("enigma.entry.hide")}
                  aria-pressed={shown !== null}
                  onClick={toggle}
                >
                  {shown === null ? <Eye size={16} /> : <EyeOff size={16} />}
                </ActionIcon>
              </Tooltip>
              <Tooltip label={t("enigma.copy.password")}>
                <ActionIcon
                  variant="subtle"
                  aria-label={t("enigma.copy.password")}
                  onClick={() => onCopy("password")}
                >
                  <Copy size={16} />
                </ActionIcon>
              </Tooltip>
            </dd>
            <dd className={classes.below}>
              <StrengthMeter score={entry.strength} />
              <span className={classes.muted}>
                {t("enigma.entry.changed", { date: date(entry.passwordChangedAt) })}
              </span>
            </dd>
          </div>
        )}
        {entry.hasTotp && !trashed && (
          <div className={classes.field}>
            <dt>{t("enigma.field.totp")}</dt>
            <dd>
              <TotpCode entryId={entry.id} onCopy={() => onCopy("totp")} onFailure={onFailure} />
            </dd>
          </div>
        )}
        {entry.url && (
          <div className={classes.field}>
            <dt>{t("enigma.field.url")}</dt>
            <dd>
              <span className={classes.value}>{entry.url}</span>
              {link && (
                <Tooltip label={t("enigma.entry.open")}>
                  <ActionIcon
                    variant="subtle"
                    aria-label={t("enigma.entry.open")}
                    onClick={() => void openExternal(link).catch(onFailure)}
                  >
                    <ExternalLink size={16} />
                  </ActionIcon>
                </Tooltip>
              )}
            </dd>
          </div>
        )}
        {entry.notes && (
          <div className={classes.field}>
            <dt>{t("enigma.field.notes")}</dt>
            <dd>
              <span className={`${classes.value} ${classes.notes}`}>{entry.notes}</span>
            </dd>
          </div>
        )}
        {entry.tags.length > 0 && (
          <div className={classes.field}>
            <dt>{t("enigma.field.tags")}</dt>
            <dd className={classes.tags}>
              {entry.tags.map((tag) => (
                <span key={tag} className={classes.tag}>
                  {tag}
                </span>
              ))}
            </dd>
          </div>
        )}
        {entry.history.length > 0 && (
          <div className={classes.field}>
            <dt>{t("enigma.entry.history", { count: entry.history.length })}</dt>
            {entry.history.map((replacedAt, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the history of one entry, newest first.
              <dd key={index}>
                <span
                  className={`${classes.value} ${classes.secret}`}
                  data-shown={index in shownOld || undefined}
                >
                  {shownOld[index] ?? "••••••••"}
                </span>
                <span className={classes.muted}>
                  {t("enigma.entry.replaced", { date: date(replacedAt) })}
                </span>
                <Tooltip
                  label={index in shownOld ? t("enigma.entry.hide") : t("enigma.entry.show")}
                >
                  <ActionIcon
                    variant="subtle"
                    aria-label={t("enigma.entry.showOld", { date: date(replacedAt) })}
                    aria-pressed={index in shownOld}
                    onClick={() => toggleOld(index)}
                  >
                    {index in shownOld ? <EyeOff size={16} /> : <Eye size={16} />}
                  </ActionIcon>
                </Tooltip>
              </dd>
            ))}
          </div>
        )}
      </dl>
      <Text size="xs" c="var(--bw-text-muted)">
        {t("enigma.entry.dates", {
          created: date(entry.createdAt),
          modified: date(entry.modifiedAt),
        })}
      </Text>
    </article>
  );
}
