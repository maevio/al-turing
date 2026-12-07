// Profiles (D-136): the people who use the app on this device, each with a name, a picture and
// workspaces of their own. Changing the profile opens its workspace: reload after a change.
import { invoke } from "@tauri-apps/api/core";
import type { SwitchResult } from "./storage";

export interface ProfileEntry {
  id: string;
  /** May be empty: the first profile starts without a name. */
  name: string;
  /** A picture value as in `features/settings/picture.ts`; never an attachment. */
  picture: string | null;
  /** The id of a preset color; null follows the accent color. */
  color: string | null;
  active: boolean;
}

/** How a profile presents itself. */
export interface ProfileLook {
  name: string;
  picture: string | null;
  color: string | null;
}

/** The profiles in the order they were made; empty while the settings cannot be read. */
export const listProfiles = () => invoke<ProfileEntry[]>("list_profiles");

/** A new profile with a new, empty workspace named `workspaceName`; it becomes the active one. */
export const createProfile = (look: ProfileLook, workspaceName: string) =>
  invoke<SwitchResult>("create_profile", { look, workspaceName });

export const updateProfile = (id: string, look: ProfileLook) =>
  invoke<void>("update_profile", { id, look });

/** Takes a profile off this device's list; its workspaces stay. Never the active one. */
export const removeProfile = (id: string) => invoke<void>("remove_profile", { id });

/** Opens the workspace of another profile, which then is the active one. */
export const switchProfile = (id: string) => invoke<SwitchResult>("switch_profile", { id });
