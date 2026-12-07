// The unlocked mail area (M26-4): folders on the left, the list in the middle, the opened mail on
// the right – like a desktop mail program. Writing happens in a dialog above it.
import { Button, Group, Text, Tooltip } from "@mantine/core";
import { MailPlus, RefreshCw, ShieldCheck, X } from "lucide-react";
import { useCallback, useState } from "react";
import type {
  MailAccountView,
  MailDraft,
  MailDraftItem,
  MailItem,
  MailMessage,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import { formatMoment, formatTime, useDateFormats } from "../../ui/dateFormat";
import type { Vault } from "../enigma/useVault";
import { AccountDialog, RemoveAccountDialog } from "./AccountDialog";
import { Composer, type ComposerStart } from "./Composer";
import { FolderPane } from "./FolderPane";
import { DraftList, MessageList } from "./MessageList";
import { MessageReader } from "./MessageReader";
import classes from "./mail.module.css";
import { EMPTY_DRAFT, forwardDraft, personText, replyDraft, withSignature } from "./mailModel";
import { useMail } from "./useMail";

export type ReplyKind = "reply" | "replyAll" | "forward";

function Welcome({ onAdd }: { onAdd: () => void }) {
  const { t } = useI18n();
  return (
    <div className={classes.welcome}>
      <div className={classes.welcomeCard}>
        <h1 className={classes.welcomeTitle}>{t("mail.title")}</h1>
        <p className={classes.lead}>{t("mail.welcome.intro")}</p>
        <ul className={classes.safety}>
          {(
            [
              "mail.welcome.tls",
              "mail.welcome.vault",
              "mail.welcome.html",
              "mail.welcome.files",
            ] as MessageKey[]
          ).map((key) => (
            <li key={key}>
              <ShieldCheck size={16} aria-hidden />
              <span>{t(key)}</span>
            </li>
          ))}
        </ul>
        <Button leftSection={<MailPlus size={16} />} onClick={onAdd}>
          {t("mail.account.add")}
        </Button>
      </div>
    </div>
  );
}

export function MailScreen({ vault }: { vault: Vault }) {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const mail = useMail(vault);
  const [composer, setComposer] = useState<ComposerStart | null>(null);
  const [editing, setEditing] = useState<MailAccountView | "new" | null>(null);
  const [removing, setRemoving] = useState<MailAccountView | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const account = mail.account;

  const write = useCallback(
    (draft: MailDraft = EMPTY_DRAFT, extra: Partial<ComposerStart> = {}) => {
      if (!account) return;
      setComposer({
        account,
        draft:
          draft === EMPTY_DRAFT ? { ...draft, text: withSignature("", account.signature) } : draft,
        draftId: null,
        answering: null,
        withoutFiles: false,
        ...extra,
      });
    },
    [account],
  );

  const answer = (kind: ReplyKind, item: MailItem, message: MailMessage) => {
    if (!account) return;
    const from = message.summary.from;
    const date = message.summary.date ? formatMoment(message.summary.date, language, formats) : "";
    if (kind === "forward") {
      const header = [
        t("mail.forward.header"),
        `${t("mail.field.from")}: ${from ? personText(from) : ""}`,
        `${t("mail.field.date")}: ${date}`,
        `${t("mail.field.subject")}: ${message.summary.subject}`,
        `${t("mail.field.to")}: ${message.summary.to.map(personText).join(", ")}`,
      ].join("\n");
      write(forwardDraft(message, account, header), {
        withoutFiles: message.attachments.length > 0,
      });
      return;
    }
    const header = t("mail.reply.header", {
      date,
      // With the real address: the shown name alone may pretend to be someone else.
      name: from ? personText(from) : t("mail.unknownSender"),
    });
    write(replyDraft(message, account, kind === "replyAll", header), { answering: item });
  };

  const openDraft = (item: MailDraftItem) => {
    if (!account) return;
    setComposer({
      account,
      draft: item.draft,
      draftId: item.id,
      answering: null,
      withoutFiles: false,
    });
  };

  if (mail.accounts === null) return null;

  const dialogs = (
    <>
      <AccountDialog
        target={editing}
        onClose={() => setEditing(null)}
        onSaved={(saved) => {
          setEditing(null);
          void mail.reloadAccounts(saved.id);
        }}
      />
      <RemoveAccountDialog
        account={removing}
        onClose={() => setRemoving(null)}
        onRemoved={() => {
          setRemoving(null);
          void mail.reloadAccounts();
        }}
        onFailed={mail.failed}
      />
    </>
  );

  if (mail.accounts.length === 0) {
    return (
      <>
        <Welcome onAdd={() => setEditing("new")} />
        {dialogs}
      </>
    );
  }

  const lastSync = mail.lastSync
    ? formatTime(mail.lastSync, language, formats.time, { hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <>
      <header className={classes.head}>
        <h1 className={classes.title}>{t("mail.title")}</h1>
        <Group gap="xs">
          {mail.syncProblem ? (
            <Text size="sm" c="var(--bw-danger)" role="status">
              {t("mail.sync.failed", { reason: t(mail.syncProblem) })}
            </Text>
          ) : (
            lastSync && (
              <Text size="sm" c="var(--bw-text-muted)" role="status">
                {t("mail.sync.last", { time: lastSync })}
              </Text>
            )
          )}
          <Tooltip label={t("mail.sync.now")}>
            <Button
              variant="default"
              aria-label={t("mail.sync.now")}
              loading={mail.syncing}
              onClick={() => void mail.sync(false)}
            >
              <RefreshCw size={16} />
            </Button>
          </Tooltip>
          <Button leftSection={<MailPlus size={16} />} onClick={() => write()}>
            {t("mail.compose.new")}
          </Button>
        </Group>
      </header>
      {mail.problem && (
        <div className={classes.problem} role="alert">
          <span>{t(mail.problem)}</span>
          <button
            type="button"
            className={classes.iconButton}
            aria-label={t("mail.dismiss")}
            onClick={() => mail.setProblem(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}
      {notice && (
        <div className={classes.notice} role="status">
          <span>{t(notice)}</span>
          <button
            type="button"
            className={classes.iconButton}
            aria-label={t("mail.dismiss")}
            onClick={() => setNotice(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}
      <div className={classes.body}>
        <FolderPane
          mail={mail}
          onAddAccount={() => setEditing("new")}
          onEditAccount={setEditing}
          onRemoveAccount={setRemoving}
        />
        {mail.folder === "unsent" ? (
          <DraftList drafts={mail.drafts} onOpen={openDraft} />
        ) : (
          <MessageList mail={mail} />
        )}
        <MessageReader
          mail={mail}
          onAnswer={answer}
          onWriteTo={(address) =>
            write({
              ...EMPTY_DRAFT,
              to: [address],
              text: withSignature("", account?.signature ?? ""),
            })
          }
        />
      </div>
      <Composer
        start={composer}
        onClose={(result) => {
          setComposer(null);
          if (result) setNotice(result);
          void mail.loadDrafts();
        }}
        onSent={(answering) => {
          if (answering) void mail.setFlag(answering, "answered", true);
          void mail.sync(false);
        }}
        onFailed={vault.commandFailed}
      />
      {dialogs}
    </>
  );
}
