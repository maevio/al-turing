#!/usr/bin/env node
// DS-T15 with the real desktop app (macOS and Linux): type in the editor, kill the app hard right
// after the last key, start it again and check that the text is there. Only the last keys typed
// within ~50 ms may be missing (docs/TESTING.md).
//
//   npm run e2e:app
//
// Uses a fresh data folder under target/ds-t15/ (NOTIZ_DATA_DIR); needs a free port 1420.

import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dataDir = join(root, "target", "ds-t15", String(Date.now()));
mkdirSync(dataDir, { recursive: true });
const APP_BINARY = join("target", "debug", "notiz-app");
// 20 ms between keys: at most the last three keys may be unconfirmed when the app is killed.
const MAX_MISSING_CHARACTERS = 3;

/** Starts `npm run tauri dev` with a scenario; resolves with the first line that has `prefix`. */
function runApp(scenario, prefix, timeoutMs) {
  const child = spawn("npm", ["run", "tauri", "dev"], {
    cwd: root,
    env: { ...process.env, NOTIZ_DATA_DIR: dataDir, NOTIZ_SELFTEST: scenario },
    // Own process group, so that the whole tree (vite, cargo, app) can be stopped afterwards.
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return new Promise((resolve, reject) => {
    let buffer = "";
    const timer = setTimeout(() => {
      stopGroup(child);
      reject(new Error(`${scenario}: no "${prefix}" line within ${timeoutMs / 1000} s`));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      for (const line of buffer.split("\n")) {
        if (line.startsWith("SELFTEST_") && !line.startsWith(prefix)) {
          // A report while waiting for a mark: the scenario failed.
          clearTimeout(timer);
          stopGroup(child);
          reject(new Error(`${scenario}: ${line}`));
          return;
        }
        if (line.startsWith(prefix)) {
          clearTimeout(timer);
          resolve({ child, payload: JSON.parse(line.slice(prefix.length)) });
          return;
        }
      }
      buffer = buffer.slice(buffer.lastIndexOf("\n") + 1);
    });
    child.stderr.on("data", () => {});
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`${scenario}: app exited (${code}) before "${prefix}"`));
    });
  });
}

/** Process ids in the child's process group whose command is the app binary. */
function appProcesses(child) {
  const list = spawnSync("ps", ["-A", "-o", "pid=,pgid=,command="], { encoding: "utf8" }).stdout;
  return list
    .split("\n")
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/))
    .filter((match) => match && Number(match[2]) === child.pid && match[3].includes(APP_BINARY))
    .map((match) => Number(match[1]));
}

function stopGroup(child) {
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    // Already gone.
  }
}

async function main() {
  console.log(`DS-T15: data folder ${dataDir}`);
  const write = await runApp("crash-write", "SELFTEST_MARK ", 6 * 60_000);
  const pids = appProcesses(write.child);
  if (pids.length === 0) throw new Error("app process not found");
  for (const pid of pids) process.kill(pid, "SIGKILL");
  console.log(`typed ${JSON.stringify(write.payload.text)}, killed app (pid ${pids.join(", ")})`);
  stopGroup(write.child);
  // Let vite release port 1420.
  await new Promise((resolve) => setTimeout(resolve, 2000));

  const verify = await runApp("crash-verify", "SELFTEST_REPORT ", 6 * 60_000);
  stopGroup(verify.child);
  const typed = write.payload.text;
  const found = verify.payload.text;
  const ok =
    verify.payload.title === write.payload.title &&
    typed.startsWith(found) &&
    typed.length - found.length <= MAX_MISSING_CHARACTERS;
  console.log(
    JSON.stringify({
      ok,
      typed,
      found,
      missing: typed.length - found.length,
      reopenedLastPage: verify.payload.reopened,
    }),
  );
  process.exit(ok ? 0 : 1);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
