// The tool as Bonsai builds it: name, parameters, sign-in binding and permission come from
// kay-plugin.json, and only `execute` comes from src/kay-agent.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { KayPluginManifestV1, resolveKayPluginContractV1 } from "@bonsai/plugin-protocol";
import type { KayAgentPluginApi, KayAgentToolExecute } from "@bonsai/plugin-sdk/kay-agent";
import { describedToolForTest, invokeToolForTest } from "@bonsai/plugin-sdk/kay-agent/testing";

import activate from "../src/kay-agent.ts";
import { fakeGitHub, WIDGETS } from "./fixtures.ts";

const contract = resolveKayPluginContractV1(KayPluginManifestV1.parse(JSON.parse(readFileSync(new URL("../kay-plugin.json", import.meta.url), "utf8"))));

function tools(fetch: (input: string, init?: RequestInit) => Promise<Response>) {
  const executes = new Map<string, KayAgentToolExecute>();
  activate({
    network: { fetch: (input: string | URL | Request, init?: RequestInit) => fetch(String(input), init) },
    implementTool: (localId: string, execute: KayAgentToolExecute) => void executes.set(localId, execute),
  } as unknown as KayAgentPluginApi);
  return (localId: string) => describedToolForTest(contract, localId, executes.get(localId)!);
}

const signedIn = { cwd: "/", model: undefined, credential: { accessToken: "t0ken", accountId: "me", schemeId: "github.oauth" } } as never;

test("activate() supplies every tool the manifest describes, and nothing else", () => {
  const declared = contract.contributions.filter((c) => c.kind === "tool").map((c) => c.localId).sort();
  const tool = tools(fakeGitHub({}).fetch);
  assert.deepEqual(declared, ["people", "person", "taste"]);
  for (const localId of declared) assert.equal(tool(localId).name, `yakfinder_${localId}`);
});

test("yakfinder_people, called as a session calls it, answers from GitHub with the person's sign-in", async () => {
  const github = fakeGitHub(WIDGETS);
  const result = await invokeToolForTest(tools(github.fetch)("people"), { repo: "https://github.com/acme/widgets" }, signedIn);
  const text = result.content[0]?.type === "text" ? result.content[0].text : "";
  assert.notEqual(result.isError, true);
  assert.match(text, /^# Who builds acme\/widgets/);
  assert.ok(github.calls.length > 0 && github.calls.every((c) => c.headers.Authorization === "Bearer t0ken"));
});

test("a refused network grant and a bad repository are told to the agent as plain sentences", async () => {
  const refused = async () => { throw Object.assign(new Error("refused"), { name: "KayAgentCapabilityError" }); };
  const blocked = await invokeToolForTest(tools(refused)("people"), { repo: "acme/widgets" }, signedIn);
  assert.equal(blocked.isError, true);
  assert.match(JSON.stringify(blocked.content), /not allowed to reach api\.github\.com yet/);
  const bad = await invokeToolForTest(tools(refused)("taste"), { repo: "not-a-repo" }, signedIn);
  assert.match(JSON.stringify(bad.content), /is not a GitHub repository/);
});
