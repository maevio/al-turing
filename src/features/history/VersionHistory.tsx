// Version history of a page (OFF-03, D-21, D-62): the versions with time and kind, a read-only
// preview or a comparison of two states, restoring a whole version or single blocks (the state
// before is kept as a version) and naming the current state.
import {
  Button,
  Group,
  Loader,
  Modal,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { RotateCcw, Save } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { listVersions, loadVersion, type VersionInfo } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import { formatMoment, useDateFormats } from "../../ui/dateFormat";
import { restoreBlock } from "./blockRestore";
import { CompareView } from "./CompareView";
import {
  keepStateBeforeRestore,
  type PrepareRestore,
  restoreVersion,
  saveNamedVersion,
} from "./restore";
import classes from "./VersionHistory.module.css";

const CURRENT = "current";
type Selection = number | typeof CURRENT;
type Mode = "view" | "compare";

const selectionOf = (value: string | null): Selection =>
  value === null || value === CURRENT ? CURRENT : Number(value);

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

interface Props {
  pageId: string;
  /** The open page's document: the current state and the target of a restore. */
  doc: Y.Doc;
  opened: boolean;
  onClose: () => void;
  /** Read-only view of a state (the editor lives in features/editor). */
  renderPreview: (state: Uint8Array) => ReactNode;
  /** For pages without blocks: how a version comes back. They have no comparison by block. */
  prepareRestore?: PrepareRestore;
  /** A protected page (ED-40): versions can be looked at, compared and named, not brought back. */
  locked?: boolean;
}

export function VersionHistory({
  pageId,
  doc,
  opened,
  onClose,
  renderPreview,
  prepareRestore,
  locked = false,
}: Props) {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const [versions, setVersions] = useState<VersionInfo[] | null>(null);
  const [selected, setSelected] = useState<Selection>(CURRENT);
  const [preview, setPreview] = useState<{ key: string; state: Uint8Array } | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("view");
  const [compareWith, setCompareWith] = useState<Selection>(CURRENT);
  const [other, setOther] = useState<{ key: string; state: Uint8Array } | null>(null);
  // Bumped when blocks are brought back, so the comparison reads the page again.
  const [revision, setRevision] = useState(0);
  // The state before bringing blocks back is kept once per opening of the dialog.
  const keptBefore = useRef(false);

  const reload = useCallback(
    () =>
      listVersions(pageId).then(setVersions, (failure: unknown) =>
        setError(t("versions.loadError", { message: messageOf(failure) })),
      ),
    [pageId, t],
  );

  useEffect(() => {
    if (!opened) return;
    setSelected(CURRENT);
    setMode("view");
    setCompareWith(CURRENT);
    setName("");
    setError(null);
    setVersions(null);
    keptBefore.current = false;
    void reload();
  }, [opened, reload]);

  useEffect(() => {
    if (!opened) return;
    if (selected === CURRENT) {
      setPreview({ key: CURRENT, state: Y.encodeStateAsUpdate(doc) });
      return;
    }
    let current = true;
    setPreview(null);
    loadVersion(pageId, selected).then(
      (state) => current && setPreview({ key: String(selected), state }),
      (failure: unknown) =>
        current && setError(t("versions.loadError", { message: messageOf(failure) })),
    );
    return () => {
      current = false;
    };
  }, [opened, selected, pageId, doc, t]);

  useEffect(() => {
    if (!opened || mode !== "compare" || compareWith === CURRENT) return;
    let current = true;
    setOther(null);
    loadVersion(pageId, compareWith).then(
      (state) => current && setOther({ key: String(compareWith), state }),
      (failure: unknown) =>
        current && setError(t("versions.loadError", { message: messageOf(failure) })),
    );
    return () => {
      current = false;
    };
  }, [opened, mode, compareWith, pageId, t]);

  // The page as it is now, read when comparing starts and again after each block brought back.
  const [now, setNow] = useState<Uint8Array | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision marks a change of doc's content
  useEffect(() => {
    // Outside comparing it is cleared, so a later comparison never starts with an old state.
    setNow(opened && mode === "compare" ? Y.encodeStateAsUpdate(doc) : null);
  }, [opened, mode, doc, revision]);
  const right = compareWith === CURRENT ? now : other?.state;
  const left =
    selected === CURRENT ? now : preview?.key === String(selected) ? preview.state : null;

  const formatTime = (ms: number) => formatMoment(ms, language, formats);
  const kindText = (version: VersionInfo) =>
    ({
      auto: t("versions.auto"),
      named: t("versions.named"),
      "pre-restore": t("versions.preRestore"),
      "pre-migration": t("versions.preMigration"),
    })[version.kind] ?? version.kind;

  const run = async (action: () => Promise<void>, failureKey: MessageKey) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(t(failureKey, { message: messageOf(failure) }));
    } finally {
      setBusy(false);
    }
  };

  const restore = () =>
    run(async () => {
      if (selected === CURRENT || locked) return;
      await restoreVersion(pageId, doc, selected, prepareRestore);
      onClose();
    }, "versions.restoreError");

  const compare = (next: Mode) => {
    setMode(next);
    // Comparing the current state with itself shows nothing: start with the newest version.
    if (next === "compare" && selected === CURRENT && versions?.[0]) setSelected(versions[0].id);
  };

  const bringBack = (blockId: string) =>
    run(async () => {
      if (selected === CURRENT || !left || locked) return;
      if (!keptBefore.current) {
        await keepStateBeforeRestore(pageId);
        keptBefore.current = true;
        await reload();
      }
      restoreBlock(doc, left, blockId);
      setRevision((value) => value + 1);
    }, "compare.restoreError");

  const labelOf = (selection: Selection) => {
    if (selection === CURRENT) return t("versions.current");
    const version = versions?.find((entry) => entry.id === selection);
    if (!version) return "";
    return `${version.label ?? kindText(version)} · ${formatTime(version.createdAt)}`;
  };

  const save = () =>
    run(async () => {
      await saveNamedVersion(pageId, name);
      setName("");
      await reload();
    }, "versions.saveError");

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t("versions.title")}
      size={mode === "compare" ? "90%" : "xl"}
    >
      <div className={classes.layout}>
        <nav className={classes.list} aria-label={t("versions.list")}>
          <button
            type="button"
            className={classes.entry}
            aria-pressed={selected === CURRENT}
            onClick={() => setSelected(CURRENT)}
          >
            <span className={classes.label}>{t("versions.current")}</span>
          </button>
          {versions === null && <Loader size="xs" aria-label={t("versions.loading")} />}
          {versions?.map((version) => (
            <button
              key={version.id}
              type="button"
              className={classes.entry}
              aria-pressed={selected === version.id}
              onClick={() => setSelected(version.id)}
            >
              <span className={classes.label}>{version.label ?? kindText(version)}</span>
              <span className={classes.meta}>
                {version.label ? `${kindText(version)} · ` : ""}
                {formatTime(version.createdAt)}
              </span>
            </button>
          ))}
          {versions?.length === 0 && <p className={classes.meta}>{t("versions.empty")}</p>}
        </nav>
        <div className={classes.side}>
          <Group justify="space-between" align="flex-end" gap="xs">
            {!prepareRestore && (
              <SegmentedControl
                size="xs"
                aria-label={t("versions.mode")}
                value={mode}
                onChange={(value) => compare(value === "compare" ? "compare" : "view")}
                data={[
                  { value: "view", label: t("versions.modeView") },
                  { value: "compare", label: t("versions.modeCompare") },
                ]}
              />
            )}
            {mode === "compare" && (
              <Select
                size="xs"
                label={t("compare.with")}
                value={String(compareWith)}
                allowDeselect={false}
                onChange={(value) => setCompareWith(selectionOf(value))}
                data={[
                  { value: CURRENT, label: t("versions.current") },
                  ...(versions ?? []).map((version) => ({
                    value: String(version.id),
                    label: labelOf(version.id),
                  })),
                ]}
              />
            )}
          </Group>
          {mode === "view" ? (
            <section className={classes.preview} aria-label={t("versions.preview")}>
              {preview ? (
                <div key={preview.key}>{renderPreview(preview.state)}</div>
              ) : (
                <Loader size="sm" aria-label={t("versions.loading")} />
              )}
            </section>
          ) : (
            <section className={classes.preview} aria-label={t("compare.table")}>
              {selected === compareWith ? (
                <Text size="sm" className={classes.hint}>
                  {t("compare.sameState")}
                </Text>
              ) : left && right ? (
                <CompareView
                  before={left}
                  after={right}
                  beforeLabel={labelOf(selected)}
                  afterLabel={labelOf(compareWith)}
                  onRestoreBlock={
                    compareWith === CURRENT && selected !== CURRENT && !locked
                      ? (blockId) => void bringBack(blockId)
                      : undefined
                  }
                  busy={busy}
                />
              ) : (
                <Loader size="sm" aria-label={t("versions.loading")} />
              )}
            </section>
          )}
        </div>
      </div>
      {error && (
        <Text size="sm" c="var(--bw-danger)" role="alert" mt="sm">
          {error}
        </Text>
      )}
      <Group justify="space-between" align="flex-end" mt="md">
        <Group align="flex-end" gap="xs">
          <TextInput
            size="xs"
            label={t("versions.nameLabel")}
            placeholder={t("versions.namePlaceholder")}
            value={name}
            maxLength={100}
            onChange={(event) => setName(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && name.trim()) void save();
            }}
          />
          <Button
            size="xs"
            variant="default"
            leftSection={<Save size={14} />}
            disabled={busy || !name.trim()}
            onClick={() => void save()}
          >
            {t("versions.save")}
          </Button>
        </Group>
        <Stack gap={2} align="flex-end">
          <Button
            size="xs"
            leftSection={<RotateCcw size={14} />}
            disabled={busy || selected === CURRENT || locked}
            onClick={() => void restore()}
          >
            {t("versions.restore")}
          </Button>
          <span className={classes.meta}>
            {locked ? t("readOnly.restoreBlocked") : t("versions.restoreHint")}
          </span>
        </Stack>
      </Group>
    </Modal>
  );
}
