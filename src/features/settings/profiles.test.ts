// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createProfile,
  listProfiles,
  removeProfile,
  switchProfile,
  updateProfile,
} from "../../core/ipc";
import de from "../../i18n/de.json";
import type { MessageKey } from "../../i18n/messages";
import { installFakeBackend, uninstallFakeBackend } from "../../test/fake-backend";
import { activeProfile, profileName } from "./profiles";

const t = (key: MessageKey) => de[key];

describe("profiles (D-136)", () => {
  beforeEach(() => {
    localStorage.clear();
    installFakeBackend();
  });
  afterEach(() => {
    uninstallFakeBackend();
    localStorage.clear();
  });

  it("start with one active profile that has no name yet", async () => {
    const list = await listProfiles();
    expect(list).toHaveLength(1);
    const first = activeProfile(list);
    expect(first).toMatchObject({ name: "", picture: null, color: null });
    expect(first && profileName(first, t)).toBe("Mein Profil");
    expect(profileName({ name: "  Alex " }, t)).toBe("Alex");
  });

  it("a new one becomes active, the first stays and comes back; only an inactive one is removed", async () => {
    const [first] = await listProfiles();
    if (!first) throw new Error("no profile");
    await updateProfile(first.id, { name: " Alex ", picture: "emoji:🦊", color: "teal" });
    await createProfile({ name: "Gast", picture: null, color: null }, "Mein Arbeitsbereich");
    let list = await listProfiles();
    expect(list.map((profile) => [profile.name, profile.active])).toEqual([
      ["Alex", false],
      ["Gast", true],
    ]);
    expect(list[0]).toMatchObject({ picture: "emoji:🦊", color: "teal" });

    const guest = activeProfile(list);
    if (!guest) throw new Error("no active profile");
    await expect(removeProfile(guest.id)).rejects.toMatchObject({ kind: "other" });
    await expect(switchProfile(guest.id)).rejects.toMatchObject({ kind: "invalidRequest" });
    await switchProfile(first.id);
    await removeProfile(guest.id);
    list = await listProfiles();
    expect(list.map((profile) => [profile.name, profile.active])).toEqual([["Alex", true]]);
  });

  it("refuse a new profile without a name and a picture kept in a workspace", async () => {
    await expect(
      createProfile({ name: "  ", picture: null, color: null }, "Mein Arbeitsbereich"),
    ).rejects.toMatchObject({ kind: "invalidRequest" });
    const [first] = await listProfiles();
    if (!first) throw new Error("no profile");
    await expect(
      updateProfile(first.id, {
        name: "Alex",
        picture: `attachment:${"ab".repeat(32)}`,
        color: null,
      }),
    ).rejects.toMatchObject({ kind: "other" });
  });
});
