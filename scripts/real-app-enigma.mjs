// ENIGMA in the real app (M23, DS-T48 with the real commands): the self-test makes a vault through
// the app's own commands, saves an entry, locks, unlocks and changes the master password. Then the
// files on the disk are searched: nothing of the entry or the master passwords may be readable.
// Own data folder under target/enigma/; port 1420 must be free.
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const dataDir = join(process.cwd(), "target", "enigma", String(Date.now()));
mkdirSync(dataDir, { recursive: true });
console.log(`ENIGMA: data folder ${dataDir}`);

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
    const timeout = setTimeout(() => done({ ok: false, error: `timeout in ${scenario}` }), 600_000);
    const onData = (chunk) => {
      output += chunk.toString();
      const report = output.match(/SELFTEST_REPORT (\{.*\})/);
      if (report) done(JSON.parse(report[1]));
    };
    app.stdout.on("data", onData);
    app.stderr.on("data", onData);
  });
}

/** Every file below `dir`. */
function filesBelow(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesBelow(path) : [path];
  });
}

const report = await runApp("enigma-roundtrip");
if (!report.ok) {
  console.log(JSON.stringify({ ok: false, step: "selftest", report }));
  process.exit(1);
}

const secrets = [
  "Selbsttest Hausbank",
  "ada.lovelace",
  "streng-geheim",
  "bank.example",
  "Notiz im Selbsttest",
  "GEZDGNBVGY3TQOJQ",
  "Korrekt-Pferd",
  "Ganz-anderes-Kennwort",
];
const vaultDir = join(dataDir, "workspaces", "default", "enigma");
const vaultFiles = filesBelow(vaultDir);
const vault = readFileSync(join(vaultDir, "vault.enigma"));
// The whole data folder is searched: the workspace database, the journal and the settings too.
const leaks = filesBelow(dataDir).flatMap((path) => {
  const bytes = readFileSync(path);
  return secrets.filter((secret) => bytes.includes(secret)).map((secret) => ({ path, secret }));
});
// After the master password changed, only the new vault is left next to it: the states before
// (they open with the old password) are gone.
const names = vaultFiles.map((path) => path.slice(vaultDir.length + 1));
const result = {
  ok:
    leaks.length === 0 &&
    vault.subarray(0, 8).toString() === "ALTENIGM" &&
    names.length === 1 &&
    names[0] === "vault.enigma",
  report,
  vaultFiles: names,
  vaultBytes: vault.length,
  leaks,
};
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
