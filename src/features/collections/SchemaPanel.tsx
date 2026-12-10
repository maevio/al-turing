// Managing a collection's properties (DB-33): add, rename, reorder, change the type, delete softly
// and restore. The schema lives in the collection document. A relation (DB-15) names the collection
// it links to when it is added and keeps its type; it can show there too, as a reverse property.
import { ActionIcon, Button, Checkbox, Group, Select, Stack, Text, TextInput } from "@mantine/core";
import { ArrowDown, ArrowUp, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import type * as Y from "yjs";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import classes from "./collections.module.css";
import { PropertyConfigRow } from "./PropertyConfigRow";
import { relationTargets } from "./relationTargets";
import {
  addProperty,
  addRelation,
  deleteProperty,
  moveProperty,
  NEW_PROPERTY_TYPES,
  type NewPropertyType,
  PROPERTY_TYPES,
  type PropertyType,
  properties,
  RELATION,
  renameProperty,
  restoreProperty,
} from "./schema";
import { defaultStatusOptions } from "./status";
import { TypeChangeDialog } from "./TypeChangeDialog";
import { showInTarget, useReverseName } from "./twoWay";
import { syncSchema } from "./typeChange";

const typeKey = (type: string): MessageKey =>
  (NEW_PROPERTY_TYPES as readonly string[]).includes(type)
    ? (`collection.type.${type as NewPropertyType}` as MessageKey)
    : "collection.type.unknown";

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

export function SchemaPanel({ doc, collectionId }: { doc: Y.Doc; collectionId: string }) {
  const { t } = useI18n();
  const { pages, visibleIds } = useWorkspace();
  const [name, setName] = useState("");
  const [type, setType] = useState<NewPropertyType>("text");
  const [target, setTarget] = useState<string | null>(null);
  const [twoWay, setTwoWay] = useState(false);
  const [reverseName, setReverseName] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [change, setChange] = useState<{ id: string; type: PropertyType } | null>(null);
  const changing = change && properties(doc).find((property) => property.id === change.id);
  const shown = properties(doc);
  const deleted = properties(doc, { deleted: true });
  const targets = type === RELATION ? relationTargets(pages.values(), visibleIds) : [];
  const chosen = targets.some((candidate) => candidate.id === target) ? target : null;
  const chosenTitle = targets.find((candidate) => candidate.id === chosen)?.title;
  const ready = name.trim() !== "" && (type !== RELATION || chosen !== null);
  const reverseFallback = useReverseName(collectionId, chosen, name.trim());

  /** Saves a new relation and, if asked, adds its reverse property in the target (D-145). */
  const saveRelation = async (ownerId: string, reverse: string | null) => {
    setSaveError(null);
    try {
      // The core checks links against the saved schema: saved right away, links can follow at once.
      await syncSchema(collectionId);
    } catch (error) {
      setSaveError(t("collection.relationSaveError", { message: messageOf(error) }));
      return;
    }
    if (reverse === null) return;
    try {
      await showInTarget(doc, collectionId, ownerId, reverse);
    } catch (error) {
      setSaveError(t("collection.relationTwoWayError", { message: messageOf(error) }));
    }
  };

  const add = () => {
    const trimmed = name.trim();
    if (!ready) return;
    setName("");
    if (type !== RELATION || chosen === null) {
      addProperty(doc, trimmed, type, type === "status" ? defaultStatusOptions(t) : []);
      return;
    }
    const reverse = twoWay ? reverseName.trim() || reverseFallback : null;
    setTwoWay(false);
    setReverseName("");
    void saveRelation(addRelation(doc, trimmed, chosen), reverse);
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
              // A relation keeps its type, and no other property becomes one (D-145).
              disabled={property.type === RELATION}
              onChange={(value) => {
                if (value && value !== property.type) {
                  setChange({ id: property.id, type: value as PropertyType });
                }
              }}
              data={(property.type === RELATION ? [RELATION] : PROPERTY_TYPES).map((value) => ({
                value,
                label: t(typeKey(value)),
              }))}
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
              <PropertyConfigRow doc={doc} collectionId={collectionId} property={property} />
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
          onChange={(value) => value && setType(value as NewPropertyType)}
          data={NEW_PROPERTY_TYPES.map((value) => ({ value, label: t(typeKey(value)) }))}
        />
        {type === RELATION && (
          <Select
            size="xs"
            label={t("collection.relationTarget")}
            value={chosen}
            allowDeselect={false}
            searchable
            onChange={setTarget}
            data={targets.map((candidate) => {
              const title = candidate.title || t("sidebar.untitled");
              return {
                value: candidate.id,
                label:
                  candidate.id === collectionId
                    ? t("collection.relationTargetSelf", { title })
                    : title,
              };
            })}
          />
        )}
        <Button size="xs" variant="default" disabled={!ready} onClick={add}>
          {t("collection.addProperty")}
        </Button>
      </Group>
      {type === RELATION && chosen !== null && (
        <Group gap="xs" align="flex-end">
          <Checkbox
            size="xs"
            label={t("collection.relationTwoWay", {
              title: chosenTitle || t("sidebar.untitled"),
            })}
            checked={twoWay}
            onChange={(event) => setTwoWay(event.currentTarget.checked)}
          />
          {twoWay && (
            <TextInput
              size="xs"
              label={t("collection.relationReverseName")}
              placeholder={reverseFallback}
              value={reverseName}
              onChange={(event) => setReverseName(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") add();
              }}
            />
          )}
        </Group>
      )}
      {saveError && (
        <Text role="alert" size="sm" c="var(--bw-danger)">
          {saveError}
        </Text>
      )}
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
