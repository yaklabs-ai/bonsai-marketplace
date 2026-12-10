// The manifest must parse with Bonsai's REAL schema (a hand-rolled check drifts from the contract
// and passes while the host rejects the plugin at load), and its version must match package.json.
import { readFileSync } from "node:fs";

import { KayPluginManifestV1 } from "@bonsai/plugin-protocol";

const read = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), "utf8"));
const manifest = read("kay-plugin.json");
const failures = [];

const parsed = KayPluginManifestV1.safeParse(manifest);
if (!parsed.success) {
  for (const issue of parsed.error.issues) failures.push(`${issue.path.join(".")}: ${issue.message}`);
}
if (read("package.json").version !== manifest.version) {
  failures.push("package.json and kay-plugin.json versions differ");
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("kay-plugin.json: valid");
