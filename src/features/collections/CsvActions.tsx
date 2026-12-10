// CSV for a collection (IO-06, IO-12): this view as a file, and a file as new records. An import asks
// first how each column is to be used, shows what it looks like, and is one step to undo.
import { Button, Group, Menu, Modal, Select, Stack, Table, Text } from "@mantine/core";
import { FileSpreadsheet } from "lucide-react";
import { useState } from "react";
import type * as Y from "yjs";
import {
  type CsvPreview,
  exportCsv,
  importCsv,
  pickCsv,
  trashRecords,
  type ViewQuery,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import type { ActionHistory } from "./actionHistory";
import {
  type ColumnPlan,
  csvTargets,
  initialPlan,
  NEW_PROPERTY,
  prepareSchema,
  SKIP,
} from "./csvImport";
import { PROPERTY_TYPES, type Property, type PropertyType } from "./schema";
import { defaultStatusOptions } from "./status";
import { syncSchema } from "./typeChange";
import { FIELD_TITLE, type ViewState, visibleFields } from "./view";
import { coreFilters, fieldInUse } from "./viewFilters";

interface Props {
  doc: Y.Doc;
  collectionId: string;
  collectionTitle: string;
  viewId: string;
  view: ViewState;
  columns: Property[];
  history: ActionHistory;
  onChanged: () => void;
}

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

export function CsvActions({
  doc,
  collectionId,
  collectionTitle,
  viewId,
  view,
  columns,
  history,
  onChanged,
}: Props) {
  const { t } = useI18n();
  const [preview, setPreview] = useState<CsvPreview | null>(null);
  const [plan, setPlan] = useState<ColumnPlan[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const exportView = async () => {
    setMessage(null);
    setError(null);
    const sorts = view.sorts.filter((sort) => fieldInUse(sort.field, columns));
    const query: ViewQuery = {
      sorts,
      filters: coreFilters(view.filters, columns),
      trashed: false,
      ...(sorts.length === 0 ? { manualView: viewId } : {}),
    };
    try {
      const done = await exportCsv({
        collectionId,
        query,
        fields: visibleFields(view, columns),
        headers: {
          title: t("collection.title"),
          created: t("collection.created"),
          changed: t("collection.changed"),
        },
        suggestedName: `${collectionTitle || t("editor.titlePlaceholder")}.csv`,
      });
      if (done) {
        setMessage(t("collection.csv.exported", { count: done.records, path: done.path }));
      }
    } catch (failure) {
      setError(t("collection.csv.exportError", { message: messageOf(failure) }));
    }
  };

  const chooseFile = async () => {
    setMessage(null);
    setError(null);
    try {
      const found = await pickCsv();
      if (!found) return;
      setPlan(initialPlan(found.columns, columns));
      setPreview(found);
    } catch (failure) {
      setError(t("collection.csv.importError", { message: messageOf(failure) }));
    }
  };

  const runImport = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const mappings = prepareSchema(doc, preview.columns, plan, columns, defaultStatusOptions(t));
      // If the import fails and is tried again, what was just created is not created twice.
      setPlan((current) =>
        current.map((step, at) => {
          const field = mappings.find((mapping) => mapping.column === at)?.field;
          return field ? { ...step, target: field } : step;
        }),
      );
      await syncSchema(collectionId);
      const report = await history.perform(
        () => importCsv(collectionId, mappings),
        (result) => ({
          undo: () => trashRecords(result.created, true),
          redo: () => trashRecords(result.created, false),
        }),
      );
      setPreview(null);
      setMessage(
        t(report.keptAsText > 0 ? "collection.csv.importedKept" : "collection.csv.imported", {
          count: report.created.length,
          kept: report.keptAsText,
        }),
      );
      onChanged();
    } catch (failure) {
      setError(t("collection.csv.importError", { message: messageOf(failure) }));
    } finally {
      setBusy(false);
    }
  };

  const typeLabel = (type: string) => t(`collection.type.${type}` as MessageKey);
  const targets = [
    { value: FIELD_TITLE, label: t("collection.title") },
    { value: NEW_PROPERTY, label: t("collection.csv.newProperty") },
    ...csvTargets(columns).map((column) => ({ value: column.id, label: column.name })),
    { value: SKIP, label: t("collection.csv.skip") },
  ];
  const change = (at: number, changes: Partial<ColumnPlan>) =>
    setPlan((current) => {
      const next = current.map((step, index) => (index === at ? { ...step, ...changes } : step));
      // Only one column can be the title.
      if (changes.target !== FIELD_TITLE) return next;
      return next.map((step, index) =>
        index !== at && step.target === FIELD_TITLE ? { ...step, target: NEW_PROPERTY } : step,
      );
    });

  return (
    <>
      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <Button size="compact-xs" variant="subtle" leftSection={<FileSpreadsheet size={12} />}>
            {t("collection.csv.menu")}
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item onClick={() => void exportView()}>{t("collection.csv.export")}</Menu.Item>
          <Menu.Item onClick={() => void chooseFile()}>{t("collection.csv.import")}</Menu.Item>
        </Menu.Dropdown>
      </Menu>
      {message && (
        <Text role="status" size="xs" c="var(--bw-text-muted)">
          {message}
        </Text>
      )}
      {error && !preview && (
        <Text role="alert" size="xs" c="var(--bw-danger)">
          {error}
        </Text>
      )}
      <Modal
        opened={preview !== null}
        onClose={() => setPreview(null)}
        size="xl"
        title={t("collection.csv.title", { count: preview?.rows ?? 0 })}
      >
        <Stack gap="sm">
          <Table aria-label={t("collection.csv.columns")}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>{t("collection.csv.column")}</Table.Th>
                <Table.Th>{t("collection.csv.samples")}</Table.Th>
                <Table.Th>{t("collection.csv.target")}</Table.Th>
                <Table.Th>{t("collection.propertyType")}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {preview?.columns.map((column, at) => {
                const step = plan[at];
                return (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns can share a name and never move.
                  <Table.Tr key={at}>
                    <Table.Td>{column.name}</Table.Td>
                    <Table.Td>
                      <Text size="xs" c="var(--bw-text-muted)" lineClamp={2}>
                        {column.samples.join(" · ")}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Select
                        size="xs"
                        aria-label={t("collection.csv.targetOf", { name: column.name })}
                        value={step?.target ?? SKIP}
                        allowDeselect={false}
                        onChange={(value) => value && change(at, { target: value })}
                        data={targets}
                      />
                    </Table.Td>
                    <Table.Td>
                      {step?.target === NEW_PROPERTY ? (
                        <Select
                          size="xs"
                          aria-label={t("collection.csv.typeOf", { name: column.name })}
                          value={step.type}
                          allowDeselect={false}
                          onChange={(value) => value && change(at, { type: value as PropertyType })}
                          data={PROPERTY_TYPES.map((type) => ({
                            value: type,
                            label: typeLabel(type),
                          }))}
                        />
                      ) : null}
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
          <Text size="sm" c="var(--bw-text-muted)">
            {t("collection.csv.safety")}
          </Text>
          {error && (
            <Text role="alert" size="sm" c="var(--bw-danger)">
              {error}
            </Text>
          )}
          <Group justify="flex-end" gap="xs">
            <Button variant="default" size="xs" onClick={() => setPreview(null)}>
              {t("collection.cancel")}
            </Button>
            <Button size="xs" loading={busy} onClick={() => void runImport()}>
              {t("collection.csv.confirm", { count: preview?.rows ?? 0 })}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
