// Adding or changing an entry (M23-3). The stored password is fetched for editing and sent back
// only if it changed; an unchanged one-time secret never leaves the vault.
import {
  Button,
  Group,
  PasswordInput,
  Stack,
  Switch,
  TagsInput,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { type FormEvent, useEffect, useState } from "react";
import { enigmaReveal, enigmaSaveEntry, type VaultEntryDetail } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./enigma.module.css";
import { errorKey } from "./enigmaModel";
import { useStrength } from "./LockScreen";
import { PasswordGenerator } from "./PasswordGenerator";
import { StrengthMeter } from "./StrengthMeter";

interface Props {
  /** null for a new entry. */
  entry: VaultEntryDetail | null;
  /** Tags in use, offered while typing. */
  knownTags: string[];
  onSaved: (id: string) => void;
  onCancel: () => void;
  onFailure: (error: unknown) => void;
}

export function EntryForm({ entry, knownTags, onSaved, onCancel, onFailure }: Props) {
  const { t } = useI18n();
  const [title, setTitle] = useState(entry?.title ?? "");
  const [username, setUsername] = useState(entry?.username ?? "");
  const [url, setUrl] = useState(entry?.url ?? "");
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [tags, setTags] = useState(entry?.tags ?? []);
  const [favorite, setFavorite] = useState(entry?.favorite ?? false);
  // null until the stored password has arrived (a new entry starts empty at once).
  const [stored, setStored] = useState<string | null>(entry ? null : "");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [totp, setTotp] = useState("");
  const [removeTotp, setRemoveTotp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const score = useStrength(password);
  const entryId = entry?.id ?? null;

  // biome-ignore lint/correctness/useExhaustiveDependencies: fetched once per entry.
  useEffect(() => {
    if (!entryId) return;
    let live = true;
    enigmaReveal(entryId).then((current) => {
      if (!live) return;
      setStored(current);
      setPassword(current);
    }, onFailure);
    return () => {
      live = false;
    };
  }, [entryId]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || stored === null || !title.trim()) return;
    setBusy(true);
    setError(null);
    enigmaSaveEntry({
      id: entryId,
      title,
      username,
      password: password === stored && entryId ? null : password,
      url,
      notes,
      totp: removeTotp ? "" : totp.trim() ? totp : entry?.hasTotp ? null : "",
      tags,
      favorite,
    })
      .then(onSaved, (failure) => {
        setError(t(errorKey(failure)));
        onFailure(failure);
      })
      .finally(() => setBusy(false));
  };

  return (
    <form
      className={classes.form}
      onSubmit={submit}
      aria-label={entry ? t("enigma.form.editTitle") : t("enigma.form.newTitle")}
    >
      <Stack gap="sm">
        <TextInput
          label={t("enigma.field.title")}
          value={title}
          onChange={(event) => setTitle(event.currentTarget.value)}
          required
          data-autofocus
        />
        <TextInput
          label={t("enigma.field.username")}
          value={username}
          onChange={(event) => setUsername(event.currentTarget.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <div>
          <Group gap="xs" align="flex-end" wrap="nowrap">
            <PasswordInput
              className={classes.grow}
              label={t("enigma.field.password")}
              value={password}
              onChange={(event) => setPassword(event.currentTarget.value)}
              visible={visible}
              onVisibilityChange={setVisible}
              disabled={stored === null}
              autoComplete="off"
              spellCheck={false}
            />
            <PasswordGenerator
              onUse={(generated) => {
                setPassword(generated);
                setVisible(true);
              }}
            />
          </Group>
          <StrengthMeter score={score} />
        </div>
        <TextInput
          label={t("enigma.field.url")}
          value={url}
          onChange={(event) => setUrl(event.currentTarget.value)}
          placeholder="https://"
          autoComplete="off"
          spellCheck={false}
        />
        <TextInput
          label={t("enigma.field.totp")}
          description={entry?.hasTotp ? t("enigma.form.totpKept") : t("enigma.form.totpHint")}
          value={totp}
          onChange={(event) => setTotp(event.currentTarget.value)}
          disabled={removeTotp}
          autoComplete="off"
          spellCheck={false}
        />
        {entry?.hasTotp && (
          <Switch
            size="sm"
            label={t("enigma.form.totpRemove")}
            checked={removeTotp}
            onChange={(event) => setRemoveTotp(event.currentTarget.checked)}
          />
        )}
        <Textarea
          label={t("enigma.field.notes")}
          value={notes}
          onChange={(event) => setNotes(event.currentTarget.value)}
          autosize
          minRows={2}
          maxRows={10}
        />
        <TagsInput
          label={t("enigma.field.tags")}
          value={tags}
          onChange={setTags}
          data={knownTags}
          clearable
        />
        <Switch
          label={t("enigma.field.favorite")}
          checked={favorite}
          onChange={(event) => setFavorite(event.currentTarget.checked)}
        />
        {error && (
          <Text c="var(--bw-danger)" role="alert">
            {error}
          </Text>
        )}
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={busy} disabled={stored === null || !title.trim()}>
            {t("enigma.form.save")}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
