// Adding, changing and removing a mail account (M26-4). Before saving, the app signs in at both
// servers; only an account they accept is kept – its password in the password manager.
import {
  Button,
  Group,
  Modal,
  NumberInput,
  PasswordInput,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { ShieldCheck, TriangleAlert } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  type MailAccountView,
  type MailSecurity,
  type MailServer,
  mailRemoveAccount,
  mailSaveAccount,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./mail.module.css";
import { looksLikeAddress, mailErrorKey } from "./mailModel";
import { guessedServers, OTHER_PRESET, PRESETS, presetForAddress } from "./presets";

/** The usual ports: with TLS from the start, and with STARTTLS. */
const PORTS = { imap: { tls: 993, startTls: 143 }, smtp: { tls: 465, startTls: 587 } } as const;

function ServerFields({
  kind,
  server,
  onChange,
}: {
  kind: "imap" | "smtp";
  server: MailServer;
  onChange: (server: MailServer) => void;
}) {
  const { t } = useI18n();
  const setSecurity = (security: MailSecurity) => {
    // A usual port follows the kind of encryption; one typed by hand stays.
    const usual = Object.values(PORTS[kind]) as number[];
    onChange({
      ...server,
      security,
      port: usual.includes(server.port) ? PORTS[kind][security] : server.port,
    });
  };
  return (
    <fieldset className={classes.serverSet}>
      <legend>{t(kind === "imap" ? "mail.server.incoming" : "mail.server.outgoing")}</legend>
      <div className={classes.serverRow}>
        <TextInput
          className={classes.grow}
          label={t("mail.server.host")}
          value={server.host}
          onChange={(event) => onChange({ ...server, host: event.currentTarget.value.trim() })}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
        />
        <NumberInput
          className={classes.port}
          label={t("mail.server.port")}
          value={server.port}
          min={1}
          max={65535}
          allowDecimal={false}
          allowNegative={false}
          hideControls
          onChange={(value) => onChange({ ...server, port: typeof value === "number" ? value : 0 })}
        />
        <Select
          className={classes.security}
          label={t("mail.server.security")}
          data={[
            { value: "tls", label: t("mail.server.tls") },
            { value: "startTls", label: t("mail.server.startTls") },
          ]}
          value={server.security}
          allowDeselect={false}
          onChange={(value) => value && setSecurity(value as MailSecurity)}
        />
      </div>
    </fieldset>
  );
}

function presetOf(account: MailAccountView): string {
  return PRESETS.find((preset) => preset.imap.host === account.imap.host)?.id ?? OTHER_PRESET;
}

function validServer(server: MailServer): boolean {
  return server.host !== "" && server.port >= 1 && server.port <= 65535;
}

function AccountForm({
  existing,
  onClose,
  onSaved,
}: {
  existing: MailAccountView | null;
  onClose: () => void;
  onSaved: (account: MailAccountView) => void;
}) {
  const { t } = useI18n();
  const [presetId, setPresetId] = useState(existing ? presetOf(existing) : OTHER_PRESET);
  const [presetChosen, setPresetChosen] = useState(existing !== null);
  const [address, setAddress] = useState(existing?.address ?? "");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState(existing?.displayName ?? "");
  const [name, setName] = useState(existing?.name ?? "");
  const [username, setUsername] = useState(existing?.username ?? "");
  const [imap, setImap] = useState<MailServer>(existing?.imap ?? guessedServers("").imap);
  const [smtp, setSmtp] = useState<MailServer>(existing?.smtp ?? guessedServers("").smtp);
  const [serversTouched, setServersTouched] = useState(existing !== null);
  const [signature, setSignature] = useState(existing?.signature ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preset = PRESETS.find((known) => known.id === presetId);

  const applyPreset = (id: string, forAddress = address) => {
    setPresetId(id);
    const next = PRESETS.find((known) => known.id === id);
    const servers = next ?? guessedServers(forAddress);
    if (next || !serversTouched) {
      setImap(servers.imap);
      setSmtp(servers.smtp);
    }
  };

  const changeAddress = (value: string) => {
    setAddress(value);
    if (presetChosen) {
      if (presetId === OTHER_PRESET && !serversTouched) {
        const guess = guessedServers(value);
        setImap(guess.imap);
        setSmtp(guess.smtp);
      }
      return;
    }
    // While no provider was picked by hand, the address suggests one.
    applyPreset(presetForAddress(value)?.id ?? OTHER_PRESET, value);
  };

  const ready =
    looksLikeAddress(address) &&
    (existing !== null || password !== "") &&
    validServer(imap) &&
    validServer(smtp) &&
    !preset?.oauthOnly &&
    !busy;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    mailSaveAccount({
      id: existing?.id ?? null,
      name: name.trim() || address.trim(),
      displayName: displayName.trim(),
      address: address.trim(),
      username: username.trim() || address.trim(),
      password: password === "" ? null : password,
      imap,
      smtp,
      signature,
    })
      .then(
        (saved) => {
          setPassword("");
          onSaved(saved);
        },
        (failure) => setError(t(mailErrorKey(failure))),
      )
      .finally(() => setBusy(false));
  };

  return (
    <Modal
      opened
      onClose={() => !busy && onClose()}
      title={t(existing ? "mail.account.editTitle" : "mail.account.addTitle")}
      size="lg"
      closeOnClickOutside={false}
    >
      <form
        onSubmit={submit}
        aria-label={t(existing ? "mail.account.editTitle" : "mail.account.addTitle")}
      >
        <Stack gap="sm">
          <TextInput
            label={t("mail.account.address")}
            value={address}
            onChange={(event) => changeAddress(event.currentTarget.value)}
            type="email"
            autoComplete="off"
            spellCheck={false}
            data-autofocus
          />
          <Select
            label={t("mail.account.provider")}
            data={[
              ...PRESETS.map((known) => ({ value: known.id, label: known.label })),
              { value: OTHER_PRESET, label: t("mail.account.otherProvider") },
            ]}
            value={presetId}
            allowDeselect={false}
            onChange={(value) => {
              if (!value) return;
              setPresetChosen(true);
              applyPreset(value);
            }}
          />
          {preset?.oauthOnly && (
            <p className={classes.warning} role="note">
              <TriangleAlert size={16} aria-hidden />
              <span>{t("mail.preset.oauthOnly")}</span>
            </p>
          )}
          {preset?.hint && (
            <Text size="sm" c="var(--bw-text-muted)">
              {t(preset.hint)}
            </Text>
          )}
          <PasswordInput
            label={t("mail.account.password")}
            description={existing ? t("mail.account.passwordKeep") : t("mail.account.passwordHint")}
            value={password}
            onChange={(event) => setPassword(event.currentTarget.value)}
            autoComplete="new-password"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
          <TextInput
            label={t("mail.account.displayName")}
            description={t("mail.account.displayNameHint")}
            value={displayName}
            onChange={(event) => setDisplayName(event.currentTarget.value)}
          />
          <TextInput
            label={t("mail.account.name")}
            placeholder={address || undefined}
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <details className={classes.details} open={presetId === OTHER_PRESET}>
            <summary>{t("mail.server.title")}</summary>
            <Stack gap="sm" mt="sm">
              <TextInput
                label={t("mail.account.username")}
                placeholder={address || undefined}
                description={t("mail.account.usernameHint")}
                value={username}
                onChange={(event) => setUsername(event.currentTarget.value)}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
              />
              <ServerFields
                kind="imap"
                server={imap}
                onChange={(server) => {
                  setServersTouched(true);
                  setImap(server);
                }}
              />
              <ServerFields
                kind="smtp"
                server={smtp}
                onChange={(server) => {
                  setServersTouched(true);
                  setSmtp(server);
                }}
              />
            </Stack>
          </details>
          <Textarea
            label={t("mail.account.signature")}
            value={signature}
            onChange={(event) => setSignature(event.currentTarget.value)}
            autosize
            minRows={2}
            maxRows={6}
          />
          <p className={classes.safe}>
            <ShieldCheck size={16} aria-hidden />
            <span>{t("mail.account.safety")}</span>
          </p>
          {error && (
            <Text size="sm" c="var(--bw-danger)" role="alert">
              {error}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose} disabled={busy}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={!ready} loading={busy}>
              {t("mail.account.save")}
            </Button>
          </Group>
          {busy && (
            <Text size="sm" c="var(--bw-text-muted)" role="status" ta="right">
              {t("mail.account.checking")}
            </Text>
          )}
        </Stack>
      </form>
    </Modal>
  );
}

export function AccountDialog({
  target,
  onClose,
  onSaved,
}: {
  target: MailAccountView | "new" | null;
  onClose: () => void;
  onSaved: (account: MailAccountView) => void;
}) {
  if (target === null) return null;
  const existing = target === "new" ? null : target;
  return (
    <AccountForm
      key={existing?.id ?? "new"}
      existing={existing}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

export function RemoveAccountDialog({
  account,
  onClose,
  onRemoved,
  onFailed,
}: {
  account: MailAccountView | null;
  onClose: () => void;
  onRemoved: () => void;
  onFailed: (error: unknown) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const remove = () => {
    if (!account) return;
    setBusy(true);
    mailRemoveAccount(account.id)
      .then(onRemoved, (failure) => {
        onFailed(failure);
        onClose();
      })
      .finally(() => setBusy(false));
  };
  return (
    <Modal opened={account !== null} onClose={onClose} title={t("mail.account.removeTitle")}>
      <Stack gap="sm">
        <Text size="sm">{t("mail.account.removeText", { name: account?.name ?? "" })}</Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} data-autofocus>
            {t("common.cancel")}
          </Button>
          <Button color="var(--bw-danger)" loading={busy} onClick={remove}>
            {t("mail.account.removeConfirm")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
