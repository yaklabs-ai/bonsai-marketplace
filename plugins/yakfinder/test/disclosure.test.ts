// Bonsai runs this audit when it loads the plugin and refuses the whole agent target on one
// violation, so run the same function here against what activate() really registers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { auditPluginDisclosure, collectUriModulesFromKayAgentActivate } from "@bonsai/plugin-sdk/disclosure";

import activate from "../src/kay-agent.ts";

const manifest = JSON.parse(readFileSync(new URL("../kay-plugin.json", import.meta.url), "utf8"));

test("the plugin passes Bonsai's load-time disclosure audit", async () => {
  const violations = await auditPluginDisclosure({
    modules: collectUriModulesFromKayAgentActivate(activate),
    declaredSkills: manifest.targets.kay.agent.contributes.skills,
  });
  assert.deepEqual(violations, []);
});

test("the skill's frontmatter names the declared skill", () => {
  for (const skill of manifest.targets.kay.agent.contributes.skills) {
    const text = readFileSync(new URL(`../${skill.path}`, import.meta.url), "utf8");
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? "";
    assert.match(frontmatter, new RegExp(`^name: ${skill.localId}$`, "m"));
    assert.match(frontmatter, /^description: ".{40,}"$/m);
  }
});
