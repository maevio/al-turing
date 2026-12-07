// The opened mail (M26-4, docs/MAIL.md §3): who really sent it, the cleaned text in a sealed
// frame, attachments. Links never open directly: web addresses only after asking with the full
// address, mail addresses in a new mail.
import { ActionIcon, Button, Group, Menu, Modal, Stack, Text, Tooltip } from "@mantine/core";
import {
  Flag,
  FolderInput,
  Forward,
  Mail,
  MailOpen,
  Paperclip,
  Reply,
  ReplyAll,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  MAIL_FLAG,
  type MailItem,
  type MailMessage,
  type MailPerson,
  mailOpenAttachment,
  mailSaveAttachment,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { formatMomentLong, useDateFormats } from "../../ui/dateFormat";
import { formatSize } from "../../ui/format";
import { OpenLinkDialog } from "../editor/OpenLinkDialog";
import type { ReplyKind } from "./MailScreen";
import classes from "./mail.module.css";
import {
  isOpenableLink,
  linkMismatch,
  linkParts,
  mailKey,
  mailtoAddress,
  misleadingName,
  otherReplyTo,
  personText,
  shownLink,
} from "./mailModel";
import type { MailUi } from "./useMail";

/** Highest the frame grows; longer mails scroll inside it. */
const MAX_FRAME_PX = 20000;
/** Up to this many links the list below the mail starts open. */
const OPEN_LINKS = 5;

interface FrameLink {
  href: string;
  label: string;
}

/**
 * Takes the links out of the frame. The engine of the macOS app runs no event handlers at all in a
 * frame without scripts, not even the app's own, so a click there can't be caught and would load
 * the page inside the mail. The links turn inert and the reader lists them outside the frame
 * (docs/MAIL.md §3).
 */
function takeLinks(doc: Document): FrameLink[] {
  const links: FrameLink[] = [];
  const seen = new Set<string>();
  for (const anchor of Array.from(doc.querySelectorAll("a[href], area[href]"))) {
    const href = anchor.getAttribute("href")?.trim() ?? "";
    anchor.removeAttribute("href");
    anchor.setAttribute("data-link", "");
    if (!isOpenableLink(href) || seen.has(href)) continue;
    seen.add(href);
    links.push({ href, label: (anchor.textContent ?? "").replace(/\s+/g, " ").trim() });
  }
  const style = doc.createElement("style");
  style.textContent = "a[data-link]{text-decoration:underline}";
  doc.head?.append(style);
  return links;
}

/** Height of the content; scrollHeight alone never drops below the frame's current height. */
function contentHeight(doc: Document): number {
  const root = doc.documentElement;
  return Math.ceil(Math.max(root.getBoundingClientRect().height, doc.body?.scrollHeight ?? 0));
}

/**
 * The cleaned HTML in a frame without scripts (sandbox without allow-scripts) and with its own
 * CSP. The app only reads the frame to fit its height and to take out the links.
 */
function HtmlBody({ html, onLink }: { html: string; onLink: (href: string) => void }) {
  const { t } = useI18n();
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(80);
  const [links, setLinks] = useState<FrameLink[]>([]);

  const measure = useCallback(() => {
    const doc = frame.current?.contentDocument;
    if (doc) setHeight(Math.min(MAX_FRAME_PX, Math.max(80, contentHeight(doc))));
  }, []);

  // A narrower frame makes the text longer. Watched from outside: inside the frame nothing runs.
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      measure();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [measure]);

  const onLoad = () => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    setLinks(takeLinks(doc));
    measure();
  };

  return (
    <>
      <iframe
        ref={frame}
        title={t("mail.reader.content")}
        className={classes.frame}
        sandbox="allow-same-origin"
        referrerPolicy="no-referrer"
        srcDoc={html}
        onLoad={onLoad}
        style={{ height }}
      />
      {links.length > 0 && (
        <details className={classes.links} open={links.length <= OPEN_LINKS}>
          <summary>{t("mail.reader.links", { count: links.length })}</summary>
          <p className={classes.quiet}>{t("mail.reader.linksHint")}</p>
          <ul aria-label={t("mail.reader.linksLabel")}>
            {links.map((link) => (
              <li key={link.href}>
                <button
                  type="button"
                  className={classes.linkItem}
                  title={shownLink(link.href)}
                  onClick={() => onLink(link.href)}
                >
                  {link.label && <span className={classes.linkLabel}>{link.label}</span>}
                  <span className={classes.linkAddress}>{shownLink(link.href)}</span>
                </button>
                {linkMismatch(link.label, link.href) && (
                  <span className={classes.riskTag}>{t("mail.reader.linkMismatch")}</span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function TextBody({ text, onLink }: { text: string; onLink: (href: string) => void }) {
  return (
    <div className={classes.textBody}>
      {linkParts(text).map((part, index) =>
        part.kind === "text" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts never move.
          <span key={index}>{part.text}</span>
        ) : (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: the parts never move.
            key={index}
            type="button"
            className={classes.textLink}
            onClick={() => onLink(part.href)}
          >
            {part.text}
          </button>
        ),
      )}
    </div>
  );
}

function People({ label, people }: { label: string; people: MailPerson[] }) {
  if (people.length === 0) return null;
  return (
    <div className={classes.headerLine}>
      <dt>{label}</dt>
      <dd>{people.map(personText).join(", ")}</dd>
    </div>
  );
}

interface Props {
  mail: MailUi;
  onAnswer: (kind: ReplyKind, item: MailItem, message: MailMessage) => void;
  onWriteTo: (address: string) => void;
}

export function MessageReader({ mail, onAnswer, onWriteTo }: Props) {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const [link, setLink] = useState<string | null>(null);
  const [confirmForever, setConfirmForever] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const item = mail.selected;
  const message = mail.message;
  const itemKey = item ? `${item.folder}:${item.uid}` : null;

  useEffect(() => {
    if (itemKey !== null) setSaved(null);
  }, [itemKey]);

  if (!item) {
    return (
      <div className={classes.readerSide}>
        <p className={classes.empty}>{t("mail.reader.none")}</p>
      </div>
    );
  }

  const follow = (href: string) => {
    const address = mailtoAddress(href);
    if (address) onWriteTo(address);
    else if (isOpenableLink(href)) setLink(href);
  };
  const seen = (item.flags & MAIL_FLAG.seen) !== 0;
  const flagged = (item.flags & MAIL_FLAG.flagged) !== 0;
  const inTrash = mail.inTrash(item);
  const targets = mail.folders.filter((folder) => folder.selectable && folder.id !== item.folder);
  const summary = message?.summary ?? item.summary;
  const from = summary.from;
  const replyTo = otherReplyTo({ summary });

  return (
    <article className={classes.readerSide} aria-label={t("mail.reader.label")}>
      <div className={classes.toolbar} role="toolbar" aria-label={t("mail.reader.actions")}>
        <Group gap={6}>
          <Button
            size="xs"
            variant="default"
            leftSection={<Reply size={14} />}
            disabled={!message}
            onClick={() => message && onAnswer("reply", item, message)}
          >
            {t("mail.action.reply")}
          </Button>
          <Button
            size="xs"
            variant="default"
            leftSection={<ReplyAll size={14} />}
            disabled={!message}
            onClick={() => message && onAnswer("replyAll", item, message)}
          >
            {t("mail.action.replyAll")}
          </Button>
          <Button
            size="xs"
            variant="default"
            leftSection={<Forward size={14} />}
            disabled={!message}
            onClick={() => message && onAnswer("forward", item, message)}
          >
            {t("mail.action.forward")}
          </Button>
        </Group>
        <Group gap={4}>
          <Tooltip label={t(seen ? "mail.action.markUnread" : "mail.action.markRead")}>
            <ActionIcon
              variant="subtle"
              aria-label={t(seen ? "mail.action.markUnread" : "mail.action.markRead")}
              onClick={() => void mail.setFlag(item, "seen", !seen)}
            >
              {seen ? <Mail size={16} /> : <MailOpen size={16} />}
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t(flagged ? "mail.action.unflag" : "mail.action.flag")}>
            <ActionIcon
              variant="subtle"
              aria-label={t(flagged ? "mail.action.unflag" : "mail.action.flag")}
              aria-pressed={flagged}
              onClick={() => void mail.setFlag(item, "flagged", !flagged)}
            >
              <Flag size={16} className={flagged ? classes.flag : undefined} />
            </ActionIcon>
          </Tooltip>
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <Tooltip label={t("mail.action.move")}>
                <ActionIcon
                  variant="subtle"
                  aria-label={t("mail.action.move")}
                  disabled={targets.length === 0}
                >
                  <FolderInput size={16} />
                </ActionIcon>
              </Tooltip>
            </Menu.Target>
            <Menu.Dropdown>
              {targets.map((folder) => (
                <Menu.Item key={folder.id} onClick={() => void mail.move(item, folder.id)}>
                  {folder.role ? t(`mail.role.${folder.role}` as const) : folder.label}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
          <Tooltip label={t(inTrash ? "mail.action.deleteForever" : "mail.action.delete")}>
            <ActionIcon
              variant="subtle"
              color="var(--bw-danger)"
              aria-label={t(inTrash ? "mail.action.deleteForever" : "mail.action.delete")}
              onClick={() => (inTrash ? setConfirmForever(true) : void mail.remove(item))}
            >
              <Trash2 size={16} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </div>

      <header className={classes.readerHead}>
        <h2 className={classes.subject}>{summary.subject || t("mail.noSubject")}</h2>
        <dl className={classes.headerLines}>
          <div className={classes.headerLine}>
            <dt>{t("mail.field.from")}</dt>
            <dd>
              {from ? (
                <>
                  <strong>{from.name || from.address}</strong>{" "}
                  <span className={classes.address}>&lt;{from.address}&gt;</span>
                </>
              ) : (
                t("mail.unknownSender")
              )}
            </dd>
          </div>
          <People label={t("mail.field.to")} people={summary.to} />
          <People label={t("mail.field.cc")} people={summary.cc} />
          {summary.date > 0 && (
            <div className={classes.headerLine}>
              <dt>{t("mail.field.date")}</dt>
              <dd>{formatMomentLong(summary.date, language, formats.time)}</dd>
            </div>
          )}
        </dl>
        {misleadingName(from) && (
          <p className={classes.warning} role="note">
            <TriangleAlert size={16} aria-hidden />
            <span>{t("mail.reader.misleadingName", { address: from?.address ?? "" })}</span>
          </p>
        )}
        {replyTo.length > 0 && (
          <p className={classes.warning} role="note">
            <TriangleAlert size={16} aria-hidden />
            <span>
              {t("mail.reader.otherReplyTo", {
                addresses: replyTo.map((p) => p.address).join(", "),
              })}
            </span>
          </p>
        )}
      </header>

      {!message ? (
        <p className={classes.empty}>{mail.messageBusy ? t("mail.reader.loading") : ""}</p>
      ) : (
        <>
          {message.blockedImages > 0 && (
            <p className={classes.quiet} role="note">
              {t("mail.reader.blockedImages", { count: message.blockedImages })}
            </p>
          )}
          {message.attachments.length > 0 && (
            <ul className={classes.files} aria-label={t("mail.reader.attachments")}>
              {message.attachments.map((file) => (
                <li key={file.index} className={classes.file}>
                  <Paperclip size={14} aria-hidden className={classes.fileIcon} />
                  <span className={classes.fileName}>{file.name}</span>
                  <span className={classes.muted}>{formatSize(file.size, language)}</span>
                  {file.risky && <span className={classes.riskTag}>{t("mail.file.risky")}</span>}
                  <span className={classes.grow} />
                  <Button
                    size="compact-xs"
                    variant="default"
                    disabled={file.risky}
                    title={file.risky ? t("mail.file.riskyHint") : undefined}
                    aria-label={t("mail.file.open", { name: file.name })}
                    onClick={() =>
                      void mailOpenAttachment(item.folder, item.uid, file.index).catch(mail.failed)
                    }
                  >
                    {t("mail.file.openShort")}
                  </Button>
                  <Button
                    size="compact-xs"
                    variant="default"
                    aria-label={t("mail.file.save", { name: file.name })}
                    onClick={() =>
                      void mailSaveAttachment(item.folder, item.uid, file.index).then(
                        (path) => path && setSaved(path),
                        mail.failed,
                      )
                    }
                  >
                    {t("mail.file.saveShort")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {saved && (
            <p className={classes.quiet} role="status">
              {t("mail.file.saved", { path: saved })}
            </p>
          )}
          {message.html ? (
            <HtmlBody key={mailKey(item)} html={message.html} onLink={follow} />
          ) : (
            <TextBody text={message.text} onLink={follow} />
          )}
        </>
      )}

      <OpenLinkDialog url={link} onClose={() => setLink(null)} />
      <Modal
        opened={confirmForever}
        onClose={() => setConfirmForever(false)}
        title={t("mail.deleteForever.title")}
      >
        <Stack gap="sm">
          <Text size="sm">{t("mail.deleteForever.text")}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirmForever(false)} data-autofocus>
              {t("common.cancel")}
            </Button>
            <Button
              color="var(--bw-danger)"
              onClick={() => {
                setConfirmForever(false);
                void mail.remove(item);
              }}
            >
              {t("mail.deleteForever.confirm")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </article>
  );
}
