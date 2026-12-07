// The mails of the chosen folder, newest first, with the search above (M26-4); and the list of
// mails begun here and not sent.
import { Button, TextInput, VisuallyHidden } from "@mantine/core";
import { Flag, Paperclip, Reply, Search } from "lucide-react";
import type { KeyboardEvent } from "react";
import { MAIL_FLAG, type MailDraftItem, type MailItem } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { useDateFormats } from "../../ui/dateFormat";
import classes from "./mail.module.css";
import { listDate, mailKey } from "./mailModel";
import type { MailUi } from "./useMail";

function Row({
  item,
  mail,
  showTo,
  folderLabel,
}: {
  item: MailItem;
  mail: MailUi;
  showTo: boolean;
  folderLabel: string | null;
}) {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const unread = (item.flags & MAIL_FLAG.seen) === 0;
  const flagged = (item.flags & MAIL_FLAG.flagged) !== 0;
  const answered = (item.flags & MAIL_FLAG.answered) !== 0;
  const people = showTo ? item.summary.to : item.summary.from ? [item.summary.from] : [];
  const who = people.map((person) => person.name || person.address).join(", ");
  const current = mail.selected !== null && mailKey(mail.selected) === mailKey(item);
  return (
    <li>
      <button
        type="button"
        className={classes.mailRow}
        aria-current={current ? "true" : undefined}
        data-unread={unread || undefined}
        data-key={mailKey(item)}
        onClick={() => void mail.open(item)}
      >
        <span className={classes.mailRowTop}>
          <span className={classes.mailWho}>
            {unread && (
              <>
                <span className={classes.dot} aria-hidden />
                <VisuallyHidden>{t("mail.unread")}</VisuallyHidden>
              </>
            )}
            {showTo && who ? t("mail.list.to", { names: who }) : who || t("mail.unknownSender")}
          </span>
          <span className={classes.mailDate}>
            {listDate(item.received, Date.now(), language, formats)}
          </span>
        </span>
        <span className={classes.mailRowBottom}>
          <span className={classes.mailSubject}>{item.summary.subject || t("mail.noSubject")}</span>
          {item.summary.attachments && (
            <Paperclip
              size={13}
              className={classes.mailMark}
              aria-label={t("mail.hasAttachments")}
            />
          )}
          {answered && (
            <Reply size={13} className={classes.mailMark} aria-label={t("mail.answered")} />
          )}
          {flagged && <Flag size={13} className={classes.flag} aria-label={t("mail.flagged")} />}
        </span>
        {folderLabel && <span className={classes.mailFolder}>{folderLabel}</span>}
      </button>
    </li>
  );
}

export function MessageList({ mail }: { mail: MailUi }) {
  const { t } = useI18n();
  const role = mail.shownFolder?.role;
  const showTo = role === "sent" || role === "drafts";
  const searching = mail.query.trim() !== "";
  const folderNames = new Map(
    mail.folders.map((folder) => [
      folder.id,
      folder.role ? t(`mail.role.${folder.role}` as const) : folder.label,
    ]),
  );

  // Up and down move through the list like in a mail program.
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const index = mail.selected
      ? mail.items.findIndex((item) => mailKey(item) === mailKey(mail.selected as MailItem))
      : -1;
    const next = mail.items[event.key === "ArrowDown" ? index + 1 : Math.max(0, index - 1)];
    if (!next) return;
    void mail.open(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-key="${mailKey(next)}"]`)?.focus();
  };

  return (
    <div className={classes.listSide}>
      <TextInput
        type="search"
        aria-label={t("mail.search.label")}
        placeholder={t("mail.search.placeholder")}
        leftSection={<Search size={14} />}
        value={mail.query}
        onChange={(event) => mail.setQuery(event.currentTarget.value)}
      />
      {mail.items.length === 0 ? (
        <p className={classes.empty}>
          {mail.listBusy
            ? t("mail.list.loading")
            : t(searching ? "mail.search.none" : "mail.list.empty")}
        </p>
      ) : (
        <ul className={classes.mails} aria-label={t("mail.list.label")} onKeyDown={onKeyDown}>
          {mail.items.map((item) => (
            <Row
              key={mailKey(item)}
              item={item}
              mail={mail}
              showTo={showTo}
              folderLabel={searching ? (folderNames.get(item.folder) ?? null) : null}
            />
          ))}
        </ul>
      )}
      {mail.canLoadMore && (
        <Button
          variant="subtle"
          size="xs"
          loading={mail.listBusy}
          onClick={() => void mail.loadMore()}
        >
          {t("mail.list.more")}
        </Button>
      )}
    </div>
  );
}

export function DraftList({
  drafts,
  onOpen,
}: {
  drafts: MailDraftItem[];
  onOpen: (draft: MailDraftItem) => void;
}) {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  return (
    <div className={classes.listSide}>
      <p className={classes.muted}>{t("mail.unsent.hint")}</p>
      {drafts.length === 0 ? (
        <p className={classes.empty}>{t("mail.unsent.empty")}</p>
      ) : (
        <ul className={classes.mails} aria-label={t("mail.unsent.title")}>
          {drafts.map((item) => (
            <li key={item.id}>
              <button type="button" className={classes.mailRow} onClick={() => onOpen(item)}>
                <span className={classes.mailRowTop}>
                  <span className={classes.mailWho}>
                    {item.draft.to.length > 0
                      ? t("mail.list.to", { names: item.draft.to.join(", ") })
                      : t("mail.unsent.noRecipient")}
                  </span>
                  <span className={classes.mailDate}>
                    {listDate(item.modified, Date.now(), language, formats)}
                  </span>
                </span>
                <span className={classes.mailRowBottom}>
                  <span className={classes.mailSubject}>
                    {item.draft.subject || t("mail.noSubject")}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
