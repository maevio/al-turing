// Accounts and folders (M26-4): the chosen account with its folders, the usual ones first, and
// the mails begun here and not sent yet.
import { ActionIcon, Menu, Select, VisuallyHidden } from "@mantine/core";
import {
  Archive,
  Ellipsis,
  FileText,
  Folder,
  Inbox,
  type LucideIcon,
  MailPlus,
  NotebookPen,
  Pencil,
  Send,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import type { MailAccountView, MailFolder, MailRole } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./mail.module.css";
import type { MailUi } from "./useMail";

const ROLE_ICON: Record<MailRole, LucideIcon> = {
  inbox: Inbox,
  drafts: FileText,
  sent: Send,
  archive: Archive,
  junk: ShieldAlert,
  trash: Trash2,
};

/** The last part of a nested folder's name, and how deep it lies. */
function folderName(folder: MailFolder): { name: string; depth: number } {
  if (!folder.delimiter) return { name: folder.label, depth: 0 };
  const parts = folder.label.split(folder.delimiter);
  return { name: parts[parts.length - 1] || folder.label, depth: parts.length - 1 };
}

interface Props {
  mail: MailUi;
  onAddAccount: () => void;
  onEditAccount: (account: MailAccountView) => void;
  onRemoveAccount: (account: MailAccountView) => void;
}

export function FolderPane({ mail, onAddAccount, onEditAccount, onRemoveAccount }: Props) {
  const { t } = useI18n();
  const account = mail.account;
  const roleName = (role: MailRole) => t(`mail.role.${role}` as const);

  return (
    <nav className={classes.folderSide} aria-label={t("mail.folders")}>
      <div className={classes.accountLine}>
        {(mail.accounts?.length ?? 0) > 1 ? (
          <Select
            size="sm"
            aria-label={t("mail.account.choose")}
            data={(mail.accounts ?? []).map((known) => ({ value: known.id, label: known.name }))}
            value={account?.id ?? null}
            onChange={(id) => id && mail.selectAccount(id)}
            allowDeselect={false}
            className={classes.grow}
          />
        ) : (
          <div className={classes.accountName}>
            <strong>{account?.name}</strong>
            {account && account.name !== account.address && (
              <span className={classes.muted}>{account.address}</span>
            )}
          </div>
        )}
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <ActionIcon variant="subtle" aria-label={t("mail.account.actions")}>
              <Ellipsis size={16} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<MailPlus size={14} />} onClick={onAddAccount}>
              {t("mail.account.add")}
            </Menu.Item>
            {account && (
              <>
                <Menu.Item
                  leftSection={<Pencil size={14} />}
                  onClick={() => onEditAccount(account)}
                >
                  {t("mail.account.edit")}
                </Menu.Item>
                <Menu.Item
                  color="var(--bw-danger)"
                  leftSection={<Trash2 size={14} />}
                  onClick={() => onRemoveAccount(account)}
                >
                  {t("mail.account.remove")}
                </Menu.Item>
              </>
            )}
          </Menu.Dropdown>
        </Menu>
      </div>
      <ul className={classes.folders}>
        {mail.folders.map((folder) => {
          const Icon = folder.role ? ROLE_ICON[folder.role] : Folder;
          const { name, depth } = folderName(folder);
          const label = folder.role ? roleName(folder.role) : name;
          return (
            <li key={folder.id}>
              <button
                type="button"
                className={classes.folder}
                style={{
                  paddingInlineStart: `calc(var(--bw-space-sm) + ${depth} * var(--bw-space-md))`,
                }}
                aria-current={mail.folder === folder.id ? "true" : undefined}
                disabled={!folder.selectable}
                onClick={() => mail.selectFolder(folder.id)}
                title={folder.label}
              >
                <Icon size={15} aria-hidden className={classes.folderIcon} />
                <span className={classes.folderName}>{label}</span>
                {folder.unread > 0 && (
                  <>
                    <span className={classes.unread} aria-hidden>
                      {folder.unread}
                    </span>
                    <VisuallyHidden>
                      {t("mail.unreadCount", { count: folder.unread })}
                    </VisuallyHidden>
                  </>
                )}
              </button>
            </li>
          );
        })}
        <li className={classes.folderGap}>
          <button
            type="button"
            className={classes.folder}
            aria-current={mail.folder === "unsent" ? "true" : undefined}
            onClick={() => mail.selectFolder("unsent")}
          >
            <NotebookPen size={15} aria-hidden className={classes.folderIcon} />
            <span className={classes.folderName}>{t("mail.unsent.title")}</span>
            {mail.drafts.length > 0 && <span className={classes.count}>{mail.drafts.length}</span>}
          </button>
        </li>
      </ul>
    </nav>
  );
}
