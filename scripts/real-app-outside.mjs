// BH-SAVE-09 in the real app: starts the debug app with the self-test "outside-change", waits until
// it is ready, then writes to its database with the sqlite3 tool – another program – and expects the
// app to notice. Own data folder under target/outside/; port 1420 must be free.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const dataDir = join(process.cwd(), "target", "outside", String(Date.now()));
mkdirSync(dataDir, { recursive: true });
const database = join(dataDir, "workspaces", "default", "workspace.sqlite");
console.log(`BH-SAVE-09: data folder ${dataDir}`);

const app = spawn("npm", ["run", "tauri", "dev"], {
  env: { ...process.env, NOTIZ_DATA_DIR: dataDir, NOTIZ_SELFTEST: "outside-change" },
  stdio: ["ignore", "pipe", "pipe"],
  detached: true,
});

let output = "";
let written = false;
const timeout = setTimeout(() => finish({ ok: false, error: "timeout" }), 240_000);

function finish(result) {
  clearTimeout(timeout);
  console.log(JSON.stringify(result));
  try {
    process.kill(-app.pid, "SIGTERM");
  } catch {
    // Already gone.
  }
  process.exit(result.ok ? 0 : 1);
}

function onData(chunk) {
  output += chunk.toString();
  if (!written && output.includes("SELFTEST_MARK")) {
    written = true;
    // Another program commits to the same file (any committed change counts).
    const result = spawnSync("sqlite3", [
      database,
      `INSERT INTO meta (key, value) VALUES ('outside-test', '${Date.now()}')`,
    ]);
    if (result.status !== 0) finish({ ok: false, error: result.stderr.toString() });
  }
  const report = output.match(/SELFTEST_REPORT (\{.*\})/);
  if (report) finish(JSON.parse(report[1]));
}

app.stdout.on("data", onData);
app.stderr.on("data", onData);
