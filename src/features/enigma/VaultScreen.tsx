// The unlocked vault (M23-3): entries on the left, the chosen one on the right, and what can be
// done with the vault as a whole. The list holds nothing secret; passwords are fetched per entry.
import { ActionIcon, Button, Group, Menu, Modal, TextInput, Tooltip } from "@mantine/core";
import {
  Download,
  Ellipsis,
  FileKey,
  KeyRound,
  Lock,
  Plus,
  Search,
  Settings,
  Star,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  enigmaCopy,
  enigmaEntries,
  enigmaExport,
  enigmaImportCsv,
  enigmaPickVault,
  enigmaPurge,
  enigmaTrash,
  type VaultCopyField,
  type VaultEntry,
  type VaultEntryDetail,
  type VaultMergeCount,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { EmptyState } from "../../ui/EmptyState";
import { EntryForm } from "./EntryForm";
import { EntryPanel } from "./EntryPanel";
import classes from "./enigma.module.css";
import {
  countEntries,
  errorKey,
  formatCountdown,
  needsCheck,
  TAG_PREFIX,
  tagsOf,
  type VaultFilter,
  visibleEntries,
} from "./enigmaModel";
import type { Vault } from "./useVault";
import {
  ChangePasswordDialog,
  CsvWarningDialog,
  ImportVaultDialog,
  PurgeDialog,
  SettingsDialog,
} from "./VaultDialogs";

/** A message about something done disappears by itself. */
const NOTICE_MS = 6000;

function LockCountdown({ lockAt }: { lockAt: number | null }) {
  const { t } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (lockAt === null) return null;
  return (
    <span className={classes.countdown} title={t("enigma.locksInHint")}>
      {t("enigma.locksIn", { time: formatCountdown((lockAt - now) / 1000) })}
    </span>
  );
}

export function VaultScreen({ vault, active }: { vault: Vault; active: boolean }) {
  const { t, language } = useI18n();
  const [entries, setEntries] = useState<VaultEntry[] | null>(null);
  const [filter, setFilter] = useState<VaultFilter>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<VaultEntryDetail | "new" | null>(null);
  /** Counts the saves, so the open entry is read again. */
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ text: string; changedOutside: boolean } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [masterOpen, setMasterOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [importFile, setImportFile] = useState<string | null>(null);
  const [purging, setPurging] = useState<VaultEntryDetail | null>(null);
  const { commandFailed, refresh, lockAt, holdOnLeave } = vault;
  useEffect(() => {
    holdOnLeave(editing !== null);
    return () => holdOnLeave(false);
  }, [editing, holdOnLeave]);

  const failed = (error: unknown) => {
    commandFailed(error);
    const kind = (error as { kind?: unknown } | null)?.kind;
    // A vault that locked meanwhile shows its lock screen; that needs no message.
    if (kind !== "vaultLocked") {
      setProblem({ text: t(errorKey(error)), changedOutside: kind === "vaultChanged" });
    }
  };
  const reload = () => enigmaEntries().then(setEntries, failed);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once when the vault opens.
  useEffect(() => {
    void reload();
  }, []);

  // When the idle time runs out, the lock screen should appear at once, not at the next poll.
  useEffect(() => {
    if (lockAt === null) return;
    const timer = setTimeout(() => void refresh(), Math.max(0, lockAt - Date.now()) + 300);
    return () => clearTimeout(timer);
  }, [lockAt, refresh]);

  useEffect(() => {
    if (notice === null) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const all = useMemo(() => entries ?? [], [entries]);
  // "Old" passwords count from the moment the list was read; that is precise enough.
  const now = useMemo(() => (entries ? Date.now() : 0), [entries]);
  const counts = useMemo(() => countEntries(all, now), [all, now]);
  const tags = useMemo(() => tagsOf(all, language), [all, language]);
  const shown = useMemo(
    () => visibleEntries(all, filter, query, now, language),
    [all, filter, query, now, language],
  );
  const done = (text: string) => {
    setProblem(null);
    setNotice(text);
  };
  const importText = (count: VaultMergeCount) =>
    t("enigma.imported", {
      added: count.added,
      updated: count.updated,
      unchanged: count.unchanged,
    });

  const copy = (field: VaultCopyField) => {
    if (!selectedId) return;
    enigmaCopy(selectedId, field).then(
      (seconds) =>
        done(seconds === null ? t("enigma.copied") : t("enigma.copiedClears", { seconds })),
      failed,
    );
  };
  const trash = (trashed: boolean) => {
    if (!selectedId) return;
    enigmaTrash([selectedId], trashed).then(() => {
      done(trashed ? t("enigma.trashed") : t("enigma.restored"));
      setSelectedId(null);
      return reload();
    }, failed);
  };
  const purge = () => {
    if (!purging) return;
    const id = purging.id;
    setPurging(null);
    enigmaPurge([id]).then(() => {
      done(t("enigma.purged"));
      setSelectedId(null);
      return reload();
    }, failed);
  };
  const exportVault = () =>
    enigmaExport().then((path) => path !== null && done(t("enigma.exported", { path })), failed);
  const importCsv = () =>
    enigmaImportCsv().then((count) => {
      if (count === null) return;
      done(importText(count));
      return reload();
    }, failed);
  const pickVault = () => enigmaPickVault().then(setImportFile, failed);

  const filters: { id: VaultFilter; label: string; count?: number }[] = [
    { id: "all", label: t("enigma.filter.all"), count: counts.all },
    { id: "favorites", label: t("enigma.filter.favorites"), count: counts.favorites },
    { id: "check", label: t("enigma.filter.check"), count: counts.check },
    ...tags.map((tag) => ({ id: `${TAG_PREFIX}${tag}`, label: tag })),
    { id: "trash", label: t("enigma.filter.trash"), count: counts.trash },
  ];

  return (
    <>
      <header className={classes.head}>
        <div>
          <h1 className={classes.title}>{t("enigma.title")}</h1>
          <p className={classes.hint}>{t("enigma.subtitle")}</p>
        </div>
        <Group gap="xs" wrap="wrap">
          <LockCountdown lockAt={lockAt} />
          <Button
            leftSection={<Plus size={16} />}
            onClick={() => {
              setEditing("new");
              setProblem(null);
            }}
          >
            {t("enigma.new")}
          </Button>
          <Button
            variant="default"
            leftSection={<Lock size={16} />}
            onClick={() => void vault.lock()}
          >
            {t("enigma.lock")}
          </Button>
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <Tooltip label={t("enigma.more")}>
                <ActionIcon variant="default" size="lg" aria-label={t("enigma.more")}>
                  <Ellipsis size={18} />
                </ActionIcon>
              </Tooltip>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<Settings size={14} />} onClick={() => setSettingsOpen(true)}>
                {t("enigma.settings.title")}
              </Menu.Item>
              <Menu.Item leftSection={<KeyRound size={14} />} onClick={() => setMasterOpen(true)}>
                {t("enigma.master.title")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item leftSection={<Upload size={14} />} onClick={() => setCsvOpen(true)}>
                {t("enigma.csv.menu")}
              </Menu.Item>
              <Menu.Item leftSection={<FileKey size={14} />} onClick={() => void pickVault()}>
                {t("enigma.importVault.menu")}
              </Menu.Item>
              <Menu.Item leftSection={<Download size={14} />} onClick={() => void exportVault()}>
                {t("enigma.export.menu")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </header>

      {problem && (
        <div className={classes.problem} role="alert">
          <span>{problem.text}</span>
          {problem.changedOutside && (
            <Group gap="xs">
              <Button size="xs" variant="default" onClick={() => void exportVault()}>
                {t("enigma.changedOutside.save")}
              </Button>
              <Button size="xs" onClick={() => void vault.lock()}>
                {t("enigma.changedOutside.reload")}
              </Button>
            </Group>
          )}
        </div>
      )}
      {notice && (
        <p className={classes.notice} role="status">
          {notice}
        </p>
      )}

      <div className={classes.body}>
        <div className={classes.listSide}>
          <TextInput
            aria-label={t("enigma.search")}
            placeholder={t("enigma.search")}
            leftSection={<Search size={14} />}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
          <Group
            gap="xs"
            className={classes.filters}
            role="group"
            aria-label={t("enigma.filter.label")}
          >
            {filters.map((one) => (
              <button
                key={one.id}
                type="button"
                className={classes.filter}
                aria-pressed={filter === one.id}
                onClick={() => setFilter(one.id)}
              >
                {one.label}
                {one.count !== undefined && <span className={classes.count}>{one.count}</span>}
              </button>
            ))}
          </Group>
          {entries !== null && shown.length === 0 && (
            <EmptyState>
              {all.length === 0
                ? t("enigma.empty.vault")
                : filter === "trash"
                  ? t("enigma.empty.trash")
                  : t("enigma.empty.filter")}
            </EmptyState>
          )}
          <ul className={classes.list} aria-label={t("enigma.list")}>
            {shown.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  className={classes.row}
                  aria-current={entry.id === selectedId ? "true" : undefined}
                  onClick={() => {
                    setSelectedId(entry.id);
                    setEditing(null);
                  }}
                >
                  <span className={classes.rowText}>
                    <span className={classes.rowTitle}>{entry.title}</span>
                    <span className={classes.rowUser}>{entry.username || entry.url}</span>
                  </span>
                  {entry.favorite && (
                    <Star
                      size={14}
                      className={classes.star}
                      aria-label={t("enigma.field.favorite")}
                    />
                  )}
                  {needsCheck(entry, now) && (
                    <TriangleAlert
                      size={14}
                      className={classes.warn}
                      aria-label={t("enigma.filter.check")}
                    />
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className={classes.detailSide}>
          {selectedId !== null ? (
            <EntryPanel
              entryId={selectedId}
              version={version}
              onCopy={copy}
              onEdit={setEditing}
              onTrash={trash}
              onPurge={setPurging}
              onFailure={failed}
            />
          ) : (
            entries !== null &&
            all.length > 0 && <p className={classes.hint}>{t("enigma.choose")}</p>
          )}
        </div>
      </div>

      {/* Making and changing an entry happens in a dialog (D-127): the list and the entry stay where
          they are, and the form takes only the room it needs. Away from the area (a shortcut can
          lead elsewhere) the dialog steps aside and keeps what was typed. */}
      <Modal
        opened={editing !== null && active}
        keepMounted
        onClose={() => setEditing(null)}
        title={editing === "new" ? t("enigma.form.newTitle") : t("enigma.form.editTitle")}
        size={560}
        closeOnClickOutside={false}
      >
        {editing !== null && (
          <EntryForm
            key={editing === "new" ? "new" : editing.id}
            entry={editing === "new" ? null : editing}
            knownTags={tags}
            onCancel={() => setEditing(null)}
            onFailure={failed}
            onSaved={(id) => {
              setEditing(null);
              setSelectedId(id);
              setVersion((count) => count + 1);
              done(t("enigma.saved"));
              void reload();
            }}
          />
        )}
      </Modal>

      {vault.status?.settings && (
        <SettingsDialog
          opened={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          settings={vault.status.settings}
          onSaved={(status) => {
            vault.setStatus(status);
            done(t("enigma.settings.saved"));
          }}
        />
      )}
      <ChangePasswordDialog
        opened={masterOpen}
        onClose={() => setMasterOpen(false)}
        onChanged={(changed) =>
          done(
            [
              changed.removedBackups > 0
                ? t("enigma.master.changedRemoved", { count: changed.removedBackups })
                : t("enigma.master.changed"),
              changed.oldCopiesLeft ? t("enigma.master.copiesLeft") : "",
            ]
              .filter(Boolean)
              .join(" "),
          )
        }
      />
      <CsvWarningDialog
        opened={csvOpen}
        onClose={() => setCsvOpen(false)}
        onContinue={() => void importCsv()}
      />
      <ImportVaultDialog
        fileName={importFile}
        onClose={() => setImportFile(null)}
        onImported={(count) => {
          done(importText(count));
          void reload();
        }}
      />
      <PurgeDialog
        title={purging?.title ?? null}
        onClose={() => setPurging(null)}
        onConfirm={purge}
      />
    </>
  );
}
