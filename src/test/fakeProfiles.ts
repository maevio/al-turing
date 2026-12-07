// Profiles for web mode (fake backend, D-136): the behaviour of the Rust commands in simple form.
// They are JSON in localStorage, because changing the profile reloads the page and web mode keeps
// nothing else across a reload. Web mode cannot open another workspace: tests read the change from
// the console.
import type { ProfileEntry, ProfileLook, SwitchResult } from "../core/ipc";

const STORE_KEY = "fake.profiles";
const MAX_NAME_CHARS = 100;

const firstProfile = (): ProfileEntry => ({
  id: "fake-profile",
  name: "",
  picture: null,
  color: null,
  active: true,
});

function load(): ProfileEntry[] {
  try {
    const stored = globalThis.localStorage?.getItem(STORE_KEY);
    const list = stored ? (JSON.parse(stored) as ProfileEntry[]) : [];
    return list.length > 0 ? list : [firstProfile()];
  } catch {
    return [firstProfile()];
  }
}

function store(list: ProfileEntry[]): void {
  globalThis.localStorage?.setItem(STORE_KEY, JSON.stringify(list));
}

function fail(kind: string, message: string): never {
  throw { kind, message };
}

/** Like `ProfileLook::checked` in Rust: the name trimmed and shortened, attachments refused. */
function checked(look: ProfileLook): ProfileLook {
  if (look.picture?.startsWith("attachment:")) fail("other", "unsupported profile picture");
  return {
    name: look.name.trim().slice(0, MAX_NAME_CHARS),
    picture: look.picture || null,
    color: look.color || null,
  };
}

function switched(id: string, name: string): SwitchResult {
  const path = `/fake/Application Support/workspaces/${id}`;
  console.info(`[fake] switch_profile ${id}`);
  return { path, name };
}

let created = 0;

export const profileHandlers: Record<string, (payload: unknown) => unknown> = {
  list_profiles: (): ProfileEntry[] => load(),
  create_profile: (payload): SwitchResult => {
    const { look, workspaceName } = payload as { look: ProfileLook; workspaceName: string };
    const shown = checked(look);
    if (!shown.name) fail("invalidRequest", "a new profile needs a name");
    const name = workspaceName.trim();
    if (!name) fail("invalidRequest", "a workspace needs a name");
    created += 1;
    const id = `fake-profile-${Date.now()}-${created}`;
    store([
      ...load().map((profile) => ({ ...profile, active: false })),
      { id, ...shown, active: true },
    ]);
    return switched(id, name);
  },
  update_profile: (payload): undefined => {
    const { id, look } = payload as { id: string; look: ProfileLook };
    const list = load();
    if (!list.some((profile) => profile.id === id)) fail("other", `unknown profile ${id}`);
    const shown = checked(look);
    store(list.map((profile) => (profile.id === id ? { ...profile, ...shown } : profile)));
    return undefined;
  },
  remove_profile: (payload): undefined => {
    const { id } = payload as { id: string };
    const list = load();
    const profile = list.find((entry) => entry.id === id);
    if (!profile) fail("other", `unknown profile ${id}`);
    if (profile.active) fail("other", "the active profile cannot be removed");
    store(list.filter((entry) => entry.id !== id));
    return undefined;
  },
  switch_profile: (payload): SwitchResult => {
    const { id } = payload as { id: string };
    const list = load();
    const target = list.find((entry) => entry.id === id);
    if (!target) fail("other", `unknown profile ${id}`);
    if (target.active) fail("invalidRequest", "this profile is active already");
    store(list.map((entry) => ({ ...entry, active: entry.id === id })));
    return switched(id, target.name);
  },
};
