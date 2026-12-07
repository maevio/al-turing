// Managing a collection's properties (DB-33): add, rename, reorder, change the type, delete softly
// and restore. The schema lives in the collection document.
import { ActionIcon, Button, Group, Select, Stack, Text, TextInput } from "@mantine/core";
import { ArrowDown, ArrowUp, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import type * as Y from "yjs";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import classes from "./collections.module.css";
import { PropertyConfigRow } from "./PropertyConfigRow";
import {
  addProperty,
  deleteProperty,
  moveProperty,
  PROPERTY_TYPES,
  type PropertyType,
  properties,
  renameProperty,
  restoreProperty,
} from "./schema";
import { defaultStatusOptions } from "./status";
import { TypeChangeDialog } from "./TypeChangeDialog";

const typeKey = (type: string): MessageKey =>
  (PROPERTY_TYPES as readonly string[]).includes(type)
    ? (`collection.type.${type as PropertyType}` as MessageKey)
    : "collection.type.unknown";

export function SchemaPanel({ doc, collectionId }: { doc: Y.Doc; collectionId: string }) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [type, setType] = useState<PropertyType>("text");
  const [change, setChange] = useState<{ id: string; type: PropertyType } | null>(null);
  const changing = change && properties(doc).find((property) => property.id === change.id);
  const shown = properties(doc);
  const deleted = properties(doc, { deleted: true });

  const add = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    addProperty(doc, trimmed, type, type === "status" ? defaultStatusOptions(t) : []);
    setName("");
  };

  return (
    <Stack gap="xs" role="group" aria-label={t("collection.properties")}>
      <Text fw={600}>{t("collection.properties")}</Text>
      {shown.length === 0 && <Text className={classes.muted}>{t("collection.noProperties")}</Text>}
      <ul className={classes.list}>
        {shown.map((property, index) => (
          <li key={property.id} className={classes.property}>
            <TextInput
              // A rename from elsewhere shows up; typing here renames only when leaving the field.
              key={property.name}
              size="xs"
              aria-label={t("collection.propertyName")}
              defaultValue={property.name}
              onBlur={(event) => {
                const value = event.currentTarget.value.trim();
                if (value && value !== property.name) renameProperty(doc, property.id, value);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
            />
            <Select
              size="xs"
              aria-label={t("collection.changeType", { name: property.name })}
              value={property.type}
              allowDeselect={false}
              onChange={(value) => {
                if (value && value !== property.type) {
                  setChange({ id: property.id, type: value as PropertyType });
                }
              }}
              data={PROPERTY_TYPES.map((value) => ({ value, label: t(typeKey(value)) }))}
            />
            <Group gap={2} wrap="nowrap">
              <ActionIcon
                variant="subtle"
                size="sm"
                aria-label={t("collection.moveUp", { name: property.name })}
                disabled={index === 0}
                onClick={() => moveProperty(doc, property.id, index - 1)}
              >
                <ArrowUp size={14} />
              </ActionIcon>
              <ActionIcon
                variant="subtle"
                size="sm"
                aria-label={t("collection.moveDown", { name: property.name })}
                disabled={index === shown.length - 1}
                onClick={() => moveProperty(doc, property.id, index + 1)}
              >
                <ArrowDown size={14} />
              </ActionIcon>
              <ActionIcon
                variant="subtle"
                size="sm"
                aria-label={t("collection.deleteProperty", { name: property.name })}
                onClick={() => deleteProperty(doc, property.id, Date.now())}
              >
                <Trash2 size={14} />
              </ActionIcon>
            </Group>
            <div className={classes.propertyConfig}>
              <PropertyConfigRow doc={doc} property={property} />
            </div>
          </li>
        ))}
      </ul>
      <Group gap="xs" align="flex-end">
        <TextInput
          size="xs"
          label={t("collection.newProperty")}
          placeholder={t("collection.newPropertyPlaceholder")}
          data-dirty={name !== ""}
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") add();
          }}
        />
        <Select
          size="xs"
          label={t("collection.propertyType")}
          value={type}
          allowDeselect={false}
          onChange={(value) => value && setType(value as PropertyType)}
          data={PROPERTY_TYPES.map((value) => ({ value, label: t(typeKey(value)) }))}
        />
        <Button size="xs" variant="default" disabled={!name.trim()} onClick={add}>
          {t("collection.addProperty")}
        </Button>
      </Group>
      {deleted.length > 0 && (
        <Stack gap={4}>
          <Text size="sm" className={classes.muted}>
            {t("collection.deletedProperties")}
          </Text>
          {deleted.map((property) => (
            <Group key={property.id} gap="xs">
              <Text size="sm">{property.name}</Text>
              <Button
                size="compact-xs"
                variant="subtle"
                leftSection={<RotateCcw size={12} />}
                onClick={() => restoreProperty(doc, property.id)}
                aria-label={t("collection.restoreProperty", { name: property.name })}
              >
                {t("collection.restore")}
              </Button>
            </Group>
          ))}
        </Stack>
      )}
      {change && changing && (
        <TypeChangeDialog
          doc={doc}
          collectionId={collectionId}
          property={changing}
          newType={change.type}
          onClose={() => setChange(null)}
        />
      )}
    </Stack>
  );
}
