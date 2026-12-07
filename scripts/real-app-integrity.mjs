// DS-T06 in the real app with the integrity check in the background (D-63): a first run makes a
// page and a backup; then a page of the database is overwritten with garbage (like a failing disk)
// and the app starts again. It must open, find the damage after the start, restore the backup,
// reload the window and show the notice. Own data folder under target/integrity/; port 1420 free.
import { spawn, spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, writeSync } from "node:fs";
import { join } from "node:path";

const dataDir = join(process.cwd(), "target", "integrity", String(Date.now()));
mkdirSync(dataDir, { recursive: true });
const database = join(dataDir, "workspaces", "default", "workspace.sqlite");
console.log(`DS-T06: data folder ${dataDir}`);

function runApp(scenario) {
  return new Promise((resolve) => {
    const app = spawn("npm", ["run", "tauri", "dev"], {
      env: { ...process.env, NOTIZ_DATA_DIR: dataDir, NOTIZ_SELFTEST: scenario },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    let output = "";
    const done = (result) => {
      clearTimeout(timeout);
      try {
        process.kill(-app.pid, "SIGTERM");
      } catch {
        // Already gone.
      }
      resolve(result);
    };
    const timeout = setTimeout(() => done({ ok: false, error: `timeout in ${scenario}` }), 300_000);
    const onData = (chunk) => {
      output += chunk.toString();
      const report = output.match(/SELFTEST_REPORT (\{.*\})/);
      if (report) done(JSON.parse(report[1]));
    };
    app.stdout.on("data", onData);
    app.stderr.on("data", onData);
  });
}

function sqlite(sql) {
  const result = spawnSync("sqlite3", [database, sql]);
  if (result.status !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

const prepared = await runApp("backups");
if (!prepared.ok) {
  console.log(JSON.stringify({ ok: false, step: "backup", prepared }));
  process.exit(1);
}
// Garbage over the first page of the update table; the app is not running.
sqlite("PRAGMA wal_checkpoint(TRUNCATE)");
const rootPage = Number(sqlite("SELECT rootpage FROM sqlite_schema WHERE name = 'doc_update'"));
const pageSize = Number(sqlite("PRAGMA page_size"));
const file = openSync(database, "r+");
writeSync(file, Buffer.alloc(pageSize, 0x99), 0, pageSize, (rootPage - 1) * pageSize);
closeSync(file);

const result = await runApp("integrity");
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
