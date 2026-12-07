#!/usr/bin/env node
// Local release build (M10-1, docs/RELEASE.md, D-24, D-85): the version goes to every place at once, the
// changelog gets its heading, all checks run, and the app is built and ad-hoc signed. Nothing leaves this
// computer: no push, no upload.
//
//   npm run release -- 0.2.0             new version: commit and tag afterwards
//   npm run release -- 0.2.0 --dry-run   only says what would happen, changes nothing
//   npm run release -- --build-only      this version again: checks and build, no commit

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const UNRELEASED = "## [Unreleased]";
const VERSION = /^\d+\.\d+\.\d+$/;

/** Whether `next` comes after `current`, by numbers: 0.10.0 is after 0.9.0. */
export function isNewer(next, current) {
  const [a, b] = [next, current].map((version) => version.split(".").map(Number));
  for (let at = 0; at < 3; at++) {
    if (a[at] !== b[at]) return a[at] > b[at];
  }
  return false;
}

/** The changelog with what was unreleased under this version, and an empty section above it again. */
export function withReleaseHeading(changelog, version) {
  const at = changelog.indexOf(UNRELEASED);
  if (at === -1) throw new Error(`CHANGELOG.md has no heading "${UNRELEASED}"`);
  const start = at + UNRELEASED.length;
  const next = changelog.indexOf("\n## ", start);
  const body = changelog.slice(start, next === -1 ? undefined : next).trim();
  if (!body) throw new Error("CHANGELOG.md says nothing about this version");
  const rest = next === -1 ? "" : changelog.slice(next + 1);
  return `${changelog.slice(0, at)}${UNRELEASED}\n\n## [${version}]\n\n${body}\n${rest ? `\n${rest}` : ""}`;
}

/** Replaces the version in a JSON file's top level, keeping everything else as it is written. */
export function withJsonVersion(text, version) {
  const replaced = text.replace(/("version":\s*")\d+\.\d+\.\d+(")/, `$1${version}$2`);
  if (replaced === text && !text.includes(`"version": "${version}"`)) {
    throw new Error("no version found");
  }
  return replaced;
}

/** Replaces the version of the workspace in the root Cargo.toml, not those of dependencies. */
export function withCargoVersion(text, version) {
  const section = text.indexOf("[workspace.package]");
  if (section === -1) throw new Error("Cargo.toml has no [workspace.package]");
  const head = text.slice(0, section);
  const tail = text.slice(section).replace(/^version = "[^"]*"/m, `version = "${version}"`);
  return head + tail;
}

function run(command, args) {
  console.log(`\n> ${command} ${args.join(" ")}`);
  execFileSync(command, args, { cwd: ROOT, stdio: "inherit" });
}

const read = (file) => readFileSync(join(ROOT, file), "utf8");

function output(command, args) {
  return execFileSync(command, args, { cwd: ROOT, encoding: "utf8" }).trim();
}

function checksAndBuild(current) {
  run("npm", ["run", "lint"]);
  run("npm", ["run", "test:all"]);
  run("npm", ["run", "check:bundle"]);
  // Only the .app on the Mac: it is what gets installed by hand, and the disk image takes minutes more.
  const bundles = process.platform === "darwin" ? ["--", "--bundles", "app"] : [];
  run("npm", ["run", "tauri", "build", ...bundles]);
  if (process.platform === "darwin") {
    const app = "target/release/bundle/macos/alturing.app";
    if (!existsSync(join(ROOT, app))) throw new Error(`${app} was not built`);
    // Apple Silicon starts nothing without a signature; an ad-hoc one is enough here (D-24).
    run("codesign", ["--verify", "--verbose", app]);
    const shown = output("/usr/libexec/PlistBuddy", [
      "-c",
      "Print :CFBundleShortVersionString",
      join(ROOT, app, "Contents/Info.plist"),
    ]);
    if (shown !== current) throw new Error(`the app says ${shown}, expected ${current}`);
    console.log(`\nBuilt: ${app} (${shown})`);
  }
}

function main(args) {
  const dryRun = args.includes("--dry-run");
  const buildOnly = args.includes("--build-only");
  const version = args.find((arg) => !arg.startsWith("--"));
  const current = JSON.parse(read("package.json")).version;
  if (buildOnly) {
    checksAndBuild(current);
    return;
  }
  if (!version || !VERSION.test(version)) {
    throw new Error("usage: npm run release -- <x.y.z> [--dry-run] | --build-only");
  }
  if (!isNewer(version, current)) throw new Error(`${version} is not after ${current}`);
  if (output("git", ["status", "--porcelain"])) {
    throw new Error("uncommitted changes: a release is made from what is committed");
  }
  const tag = `v${version}`;
  if (output("git", ["tag", "--list", tag])) throw new Error(`tag ${tag} exists already`);
  const changes = {
    "package.json": withJsonVersion(read("package.json"), version),
    "package-lock.json": read("package-lock.json").replace(
      /("name": "notiz-app",\s*"version": ")[^"]*(")/g,
      `$1${version}$2`,
    ),
    "src-tauri/tauri.conf.json": withJsonVersion(read("src-tauri/tauri.conf.json"), version),
    "Cargo.toml": withCargoVersion(read("Cargo.toml"), version),
    "CHANGELOG.md": withReleaseHeading(read("CHANGELOG.md"), version),
  };
  if (dryRun) {
    console.log(
      `${current} → ${version}, tag ${tag}; would change: ${Object.keys(changes).join(", ")}, Cargo.lock`,
    );
    return;
  }
  for (const [file, text] of Object.entries(changes)) writeFileSync(join(ROOT, file), text);
  // Writes the new version into Cargo.lock too, and fails early if anything else would have to change.
  run("cargo", ["check", "--workspace", "--offline"]);
  checksAndBuild(version);
  run("git", ["add", ...Object.keys(changes), "Cargo.lock"]);
  run("git", ["commit", "-m", `chore(release): ${tag}`]);
  run("git", ["tag", tag]);
  console.log(`\n${tag} is committed and tagged locally. Install by hand: docs/RELEASE.md.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`release: ${error.message}`);
    process.exit(1);
  }
}
