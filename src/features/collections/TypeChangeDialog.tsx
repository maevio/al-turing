// Asking before a property's type changes (DB-33): a preview of what happens to the values, after
// the confirmation a version of the collection and the change itself (typeChange.ts).
import { Button, Group, Loader, Modal, Stack, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import type * as Y from "yjs";
import { type TypeChangePreview, typeChangePreview } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import type { Property, PropertyType } from "./schema";
import { optionsForTypeChange } from "./status";
import { applyTypeChange, syncSchema } from "./typeChange";

interface Props {
  doc: Y.Doc;
  collectionId: string;
  property: Property;
  newType: PropertyType;
  onClose: () => void;
}

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

export function TypeChangeDialog({ doc, collectionId, property, newType, onClose }: Props) {
  const { t } = useI18n();
  const [preview, setPreview] = useState<TypeChangePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    syncSchema(collectionId)
      .then(() => typeChangePreview(collectionId, property.id, newType))
      .then(
        (result) => {
          if (active) setPreview(result);
        },
        (failure: unknown) => {
          if (active) {
            setError(t("collection.typeChange.error", { message: messageOf(failure) }));
          }
        },
      );
    return () => {
      active = false;
    };
  }, [collectionId, property.id, newType, t]);

  // What becomes an option: texts, or for a status without options one per phase.
  const planned = preview ? optionsForTypeChange(property, newType, preview.newOptions, t) : [];

  const confirm = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      await applyTypeChange(
        doc,
        collectionId,
        property.id,
        newType,
        planned,
        t("collection.typeChange.version", { name: property.name }),
      );
      onClose();
    } catch (failure) {
      setError(t("collection.typeChange.error", { message: messageOf(failure) }));
      setBusy(false);
    }
  };

  const type = t(`collection.type.${newType}` as MessageKey);
  return (
    <Modal
      opened
      onClose={onClose}
      title={t("collection.typeChange.title", { name: property.name, type })}
    >
      <Stack gap="sm">
        {!preview && !error && <Loader size="sm" aria-label={t("editor.loading")} />}
        {preview && preview.values === 0 && (
          <Text size="sm">{t("collection.typeChange.none")}</Text>
        )}
        {preview && preview.values > 0 && preview.notConvertible === 0 && (
          <Text size="sm">
            {t("collection.typeChange.allConvertible", { count: preview.values })}
          </Text>
        )}
        {preview && preview.notConvertible > 0 && (
          <Text size="sm">
            {t("collection.typeChange.notConvertible", {
              bad: preview.notConvertible,
              count: preview.values,
            })}
          </Text>
        )}
        {preview && preview.examples.length > 0 && (
          <Text size="sm">
            {t("collection.typeChange.examples", { examples: preview.examples.join(", ") })}
          </Text>
        )}
        {planned.length > 0 && (
          <Text size="sm">
            {t("collection.typeChange.newOptions", {
              names: planned.map((option) => option.name).join(", "),
            })}
          </Text>
        )}
        <Text size="sm" c="var(--bw-text-muted)">
          {t("collection.typeChange.safety")}
        </Text>
        {error && (
          <Text role="alert" size="sm" c="var(--bw-danger)">
            {error}
          </Text>
        )}
        <Group justify="flex-end" gap="xs">
          <Button variant="default" size="xs" onClick={onClose}>
            {t("collection.cancel")}
          </Button>
          <Button size="xs" disabled={!preview} loading={busy} onClick={() => void confirm()}>
            {t("collection.typeChange.confirm")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
