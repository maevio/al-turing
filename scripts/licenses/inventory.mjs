// What ships with the app: npm packages and Rust crates, with where they lie on disk. Used by the license
// check (D-15) and by the notices the app shows (D-87).

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { licenseOf } from "./policy.mjs";

/** All installed npm packages from the lockfile, marked as runtime (shipped) or dev. */
export function npmPackages(root) {
  const overrides = JSON.parse(readFileSync(join(root, "scripts/licenses/overrides.json"), "utf8"));
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  const result = [];
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    if (path === "" || !path.includes("node_modules/")) continue;
    const name = path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
    let license = entry.license;
    if (license === undefined) {
      const manifest = join(root, path, "package.json");
      if (existsSync(manifest)) license = licenseOf(JSON.parse(readFileSync(manifest, "utf8")));
    }
    const override = overrides.packages[name];
    result.push({
      name,
      version: entry.version ?? "?",
      license: override?.license ?? license,
      overridden: Boolean(override),
      runtime: entry.dev !== true && entry.devOptional !== true,
      dir: join(root, path),
    });
  }
  return result.sort((a, b) => a.name.localeCompare(b.name));
}

/** Crates reachable from the workspace via normal or build dependencies (dev-only crates excluded). */
export function cargoCrates(root) {
  const metadata = JSON.parse(
    execFileSync("cargo", ["metadata", "--format-version", "1", "--locked"], {
      cwd: root,
      maxBuffer: 256 * 1024 * 1024,
    }).toString(),
  );
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const packages = new Map(metadata.packages.map((pkg) => [pkg.id, pkg]));
  const seen = new Set();
  const queue = [...metadata.workspace_members];
  while (queue.length > 0) {
    const id = queue.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const dep of nodes.get(id)?.deps ?? []) {
      if (dep.dep_kinds.some((kind) => kind.kind !== "dev")) queue.push(dep.pkg);
    }
  }
  return [...seen]
    .map((id) => packages.get(id))
    .filter((pkg) => pkg?.source)
    .map((pkg) => ({
      name: pkg.name,
      version: pkg.version,
      license: pkg.license ?? "?",
      dir: dirname(pkg.manifest_path),
      licenseFile: pkg.license_file ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

const LICENSE_FILE = /^(licen[cs]e|copying|notice|unlicense|copyright)([-._].*)?$/i;
const NOT_TEXT = /\.(js|cjs|mjs|ts|json|html?|rs|toml)$/i;

/** The license files a package brings along, as text. */
export function licenseFilesOf(dir, extra = null) {
  if (!existsSync(dir)) return [];
  const names = readdirSync(dir).filter((name) => LICENSE_FILE.test(name) && !NOT_TEXT.test(name));
  if (extra && !names.includes(extra)) names.push(extra);
  return names
    .sort()
    .map((name) => join(dir, name))
    .filter((path) => existsSync(path))
    .map((path) => readFileSync(path, "utf8"));
}
