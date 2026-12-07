#!/usr/bin/env node
// Validates GitHub Actions workflows against the vendored SchemaStore schema (works offline).
// GPL-licensed validators are not allowed (D-15), so this small script replaces them.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import { parse } from "yaml";

// fileURLToPath, not URL.pathname: the latter breaks on Windows ("/C:/…") and with spaces ("%20").
const root = fileURLToPath(new URL("..", import.meta.url));
const schema = JSON.parse(readFileSync(join(root, "scripts/schemas/github-workflow.json"), "utf8"));

// SchemaStore schemas use a few non-standard keywords, so strict mode would reject the schema itself.
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const validateSchema = ajv.compile(schema);

/** Returns a list of problems for one workflow file's text; empty means valid. */
export function validateWorkflow(text) {
  let document;
  try {
    document = parse(text);
  } catch (error) {
    return [`YAML error: ${error.message}`];
  }
  const problems = [];
  if (!validateSchema(document)) {
    for (const error of validateSchema.errors ?? []) {
      problems.push(`${error.instancePath || "/"} ${error.message}`);
    }
  }
  // Actions must be pinned to a version, never a moving branch.
  for (const match of text.matchAll(/uses:\s*([^\s#]+)/g)) {
    const reference = match[1] ?? "";
    if (!reference.startsWith("./") && !/@(v\d+(\.\d+)*|[0-9a-f]{40})$/.test(reference)) {
      problems.push(`action not pinned to a version: ${reference}`);
    }
  }
  return problems;
}

function main() {
  const directory = join(root, ".github/workflows");
  const files = readdirSync(directory).filter((name) => /\.ya?ml$/.test(name));
  let failed = false;
  for (const name of files) {
    const problems = validateWorkflow(readFileSync(join(directory, name), "utf8"));
    for (const problem of problems) console.error(`${name}: ${problem}`);
    failed ||= problems.length > 0;
  }
  if (failed) process.exit(1);
  console.log(`Workflows ok (${files.length} checked).`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
