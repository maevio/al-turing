// Writing a mail (M26-4): recipients, subject, text, attachments. What is written is kept as an
// encrypted draft – when the dialog closes and every little while – so a closed window or a
// locking vault loses at most a few seconds of typing.
import { Button, Group, Modal, Stack, Text, Textarea, TextInput } from "@mantine/core";
import { Paperclip, Send, Trash2, X } from "lucide-react";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type MailAccountView,
  type MailDraft,
  type MailItem,
  type MailPickedFile,
  mailDeleteDraft,
  mailPickFiles,
  mailSaveDraft,
  mailSend,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import { formatSize } from "../../ui/format";
import classes from "./mail.module.css";
import { hasContent, looksLikeAddress, mailErrorKey, splitAddresses } from "./mailModel";

const AUTOSAVE_MS = 20_000;

export interface ComposerStart {
  account: MailAccountView;
  draft: MailDraft;
  /** The stored draft this continues, if any. */
  draftId: string | null;
  /** The mail this answers: marked as answered once sent. */
  answering: MailItem | null;
  /** A forward of a mail with attachments: they are not sent along. */
  withoutFiles: boolean;
}

interface Props {
  start: ComposerStart | null;
  /** Closed, with what to tell the user. */
  onClose: (notice: MessageKey | null) => void;
  onSent: (answering: MailItem | null) => void;
  onFailed: (error: unknown) => void;
}

export function Composer(props: Props) {
  return props.start ? <ComposerDialog {...props} start={props.start} /> : null;
}

function ComposerDialog({ start, onClose, onSent, onFailed }: Props & { start: ComposerStart }) {
  const { t, language } = useI18n();
  const account = start.account;
  const [to, setTo] = useState(start.draft.to.join(", "));
  const [cc, setCc] = useState(start.draft.cc.join(", "));
  const [bcc, setBcc] = useState(start.draft.bcc.join(", "));
  const [showCopies, setShowCopies] = useState(start.draft.cc.length + start.draft.bcc.length > 0);
  const [subject, setSubject] = useState(start.draft.subject);
  const [text, setText] = useState(start.draft.text);
  const [files, setFiles] = useState<MailPickedFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noSubjectAsked, setNoSubjectAsked] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const draftId = useRef(start.draftId);

  const draft = useMemo<MailDraft>(
    () => ({
      to: splitAddresses(to),
      cc: splitAddresses(cc),
      bcc: splitAddresses(bcc),
      subject,
      text,
      inReplyTo: start.draft.inReplyTo,
      references: start.draft.references,
    }),
    [to, cc, bcc, subject, text, start.draft.inReplyTo, start.draft.references],
  );
  const snapshot = JSON.stringify(draft);
  const savedSnapshot = useRef(JSON.stringify(start.draft));
  const changed = snapshot !== savedSnapshot.current;

  const save = useCallback(async () => {
    const now = JSON.stringify(draft);
    draftId.current = await mailSaveDraft(draftId.current, account.id, draft);
    savedSnapshot.current = now;
  }, [draft, account.id]);

  // Every little while: what was typed since is kept.
  const saveRef = useRef(save);
  saveRef.current = save;
  const pending = useRef({ changed, busy, worth: hasContent(draft) });
  pending.current = { changed, busy, worth: hasContent(draft) };
  useEffect(() => {
    const timer = setInterval(() => {
      const state = pending.current;
      if (state.changed && state.worth && !state.busy) void saveRef.current().catch(onFailed);
    }, AUTOSAVE_MS);
    return () => clearInterval(timer);
  }, [onFailed]);

  const close = async () => {
    if (busy) return;
    if (!changed || !hasContent(draft)) {
      // Kept meanwhile by the autosave: say so.
      onClose(draftId.current !== start.draftId ? "mail.compose.draftSaved" : null);
      return;
    }
    setBusy(true);
    try {
      await save();
      onClose("mail.compose.draftSaved");
    } catch (failure) {
      // Nothing is thrown away: the dialog stays open with the text.
      onFailed(failure);
      setError(t(mailErrorKey(failure)));
      setBusy(false);
    }
  };

  const discard = async () => {
    setConfirmDiscard(false);
    if (!draftId.current) {
      onClose(null);
      return;
    }
    setBusy(true);
    try {
      await mailDeleteDraft(draftId.current);
      onClose("mail.compose.discarded");
    } catch (failure) {
      onFailed(failure);
      setError(t(mailErrorKey(failure)));
      setBusy(false);
    }
  };

  const send = async () => {
    if (busy) return;
    const everyone = [...draft.to, ...draft.cc, ...draft.bcc];
    if (everyone.length === 0) {
      setError(t("mail.error.noRecipient"));
      return;
    }
    const wrong = everyone.find((entry) => !looksLikeAddress(entry));
    if (wrong) {
      setError(t("mail.compose.badAddress", { address: wrong }));
      return;
    }
    if (!draft.subject.trim() && !noSubjectAsked) {
      setNoSubjectAsked(true);
      setError(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await mailSend(
        account.id,
        draft,
        files.map((file) => file.token),
        draftId.current,
      );
      onSent(start.answering);
      onClose("mail.compose.sent");
    } catch (failure) {
      onFailed(failure);
      setError(t(mailErrorKey(failure)));
      setBusy(false);
    }
  };

  const attach = async () => {
    try {
      const picked = await mailPickFiles();
      setFiles((known) => [...known, ...picked]);
    } catch (failure) {
      onFailed(failure);
      setError(t(mailErrorKey(failure)));
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void send();
    }
  };

  const title = start.answering
    ? t("mail.compose.replyTitle")
    : start.draftId
      ? t("mail.compose.draftTitle")
      : t("mail.compose.title");

  return (
    <Modal
      opened
      onClose={() => void close()}
      title={title}
      size="xl"
      closeOnClickOutside={false}
      closeButtonProps={{ "aria-label": t("mail.compose.close") }}
    >
      <form
        className={classes.composer}
        aria-label={title}
        // Enter in a field must never send; only the button and Cmd/Ctrl+Enter do.
        onSubmit={(event) => event.preventDefault()}
        onKeyDown={onKeyDown}
      >
        <Stack gap="xs">
          <Text size="sm" c="var(--bw-text-muted)">
            {t("mail.compose.from", {
              sender: account.displayName
                ? `${account.displayName} <${account.address}>`
                : account.address,
            })}
          </Text>
          <Group gap="xs" align="flex-end" wrap="nowrap">
            <TextInput
              className={classes.grow}
              label={t("mail.field.to")}
              value={to}
              onChange={(event) => setTo(event.currentTarget.value)}
              autoComplete="off"
              spellCheck={false}
              data-autofocus={start.draft.to.length === 0 || undefined}
            />
            {!showCopies && (
              <Button variant="subtle" size="sm" onClick={() => setShowCopies(true)}>
                {t("mail.compose.copies")}
              </Button>
            )}
          </Group>
          {showCopies && (
            <>
              <TextInput
                label={t("mail.field.cc")}
                value={cc}
                onChange={(event) => setCc(event.currentTarget.value)}
                autoComplete="off"
                spellCheck={false}
              />
              <TextInput
                label={t("mail.field.bcc")}
                description={t("mail.compose.bccHint")}
                value={bcc}
                onChange={(event) => setBcc(event.currentTarget.value)}
                autoComplete="off"
                spellCheck={false}
              />
            </>
          )}
          <TextInput
            label={t("mail.field.subject")}
            value={subject}
            onChange={(event) => {
              setSubject(event.currentTarget.value);
              setNoSubjectAsked(false);
            }}
          />
          <Textarea
            label={t("mail.compose.text")}
            value={text}
            onChange={(event) => setText(event.currentTarget.value)}
            autosize
            minRows={10}
            maxRows={24}
            data-autofocus={start.draft.to.length > 0 || undefined}
          />
          {start.withoutFiles && (
            <Text size="sm" c="var(--bw-text-muted)" role="note">
              {t("mail.compose.forwardWithoutFiles")}
            </Text>
          )}
          {files.length > 0 && (
            <ul className={classes.chips} aria-label={t("mail.compose.files")}>
              {files.map((file) => (
                <li key={file.token} className={classes.chip}>
                  <Paperclip size={13} aria-hidden />
                  <span>{file.name}</span>
                  <span className={classes.muted}>{formatSize(file.size, language)}</span>
                  <button
                    type="button"
                    className={classes.iconButton}
                    aria-label={t("mail.compose.removeFile", { name: file.name })}
                    onClick={() => setFiles((known) => known.filter((f) => f.token !== file.token))}
                  >
                    <X size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {files.length > 0 && (
            <Text size="xs" c="var(--bw-text-muted)">
              {t("mail.compose.filesNotInDraft")}
            </Text>
          )}
          {noSubjectAsked && (
            <Text size="sm" c="var(--bw-warning)" role="alert">
              {t("mail.compose.noSubjectAsk")}
            </Text>
          )}
          {error && (
            <Text size="sm" c="var(--bw-danger)" role="alert">
              {error}
            </Text>
          )}
          <Group justify="space-between" mt="xs">
            <Group gap="xs">
              <Button
                variant="default"
                leftSection={<Paperclip size={14} />}
                onClick={() => void attach()}
              >
                {t("mail.compose.attach")}
              </Button>
              <Button
                variant="subtle"
                color="var(--bw-danger)"
                leftSection={<Trash2 size={14} />}
                onClick={() =>
                  changed || draftId.current ? setConfirmDiscard(true) : onClose(null)
                }
              >
                {t("mail.compose.discard")}
              </Button>
            </Group>
            <Group gap="xs">
              <Button variant="default" onClick={() => void close()} disabled={busy}>
                {t("mail.compose.saveDraft")}
              </Button>
              <Button leftSection={<Send size={14} />} loading={busy} onClick={() => void send()}>
                {noSubjectAsked ? t("mail.compose.sendAnyway") : t("mail.compose.send")}
              </Button>
            </Group>
          </Group>
        </Stack>
      </form>
      <Modal
        opened={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        title={t("mail.compose.discardTitle")}
      >
        <Stack gap="sm">
          <Text size="sm">{t("mail.compose.discardText")}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirmDiscard(false)} data-autofocus>
              {t("common.cancel")}
            </Button>
            <Button color="var(--bw-danger)" onClick={() => void discard()}>
              {t("mail.compose.discardConfirm")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Modal>
  );
}
