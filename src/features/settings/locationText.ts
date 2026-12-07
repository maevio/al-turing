// How the settings describe a kind of place (D-20): a short name and, for risky places, why.
import type { LocationKind } from "../../core/ipc";
import type { MessageKey } from "../../i18n/messages";

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

export function locationName(location: LocationKind, t: Translate): string {
  switch (location.kind) {
    case "cloudSync":
      return t("location.cloudSync", { service: location.service });
    case "network":
      return t("location.network");
    case "removable":
      return t("location.removable");
    default:
      return t("location.local");
  }
}

/** Why the live workspace should not be kept there, or null for a folder on this computer. */
export function locationRisk(location: LocationKind, t: Translate): string | null {
  switch (location.kind) {
    case "cloudSync":
      return t("storage.riskCloud");
    case "network":
      return t("storage.riskNetwork");
    case "removable":
      return t("storage.riskRemovable");
    default:
      return null;
  }
}
