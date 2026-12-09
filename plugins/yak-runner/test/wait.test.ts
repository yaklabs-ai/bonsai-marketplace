// When Yako shows, folds, leaves or stays, as the chat's run changes.
import { test } from "node:test";
import assert from "node:assert/strict";

import { stepForRun, type RunFacts } from "../src/wait.ts";

const base: RunFacts = {
  running: false,
  live: true,
  inRun: false,
  shown: "hidden",
  game: null,
};
const playing = { mode: "paused" as const, score: 42, hi: 100 };

test("a new run starts the wait", () => {
  assert.deepEqual(stepForRun({ ...base, running: true }), { kind: "wait" });
});

test("a reconnect mid-run keeps a waiting or playing Yako", () => {
  for (const shown of ["idle", "play"] as const)
    assert.deepEqual(
      stepForRun({ ...base, running: true, inRun: true, shown }),
      { kind: "keep" },
    );
  assert.deepEqual(
    stepForRun({ ...base, running: true, live: false, inRun: true, shown: "play" }),
    { kind: "keep" },
  );
});

test("the reply folds a started game to its score, and sends a waiting Yako away", () => {
  assert.deepEqual(
    stepForRun({ ...base, inRun: true, shown: "play", game: playing }),
    { kind: "fold", score: 42, hi: 100 },
  );
  assert.deepEqual(
    stepForRun({
      ...base,
      inRun: true,
      shown: "idle",
      game: { mode: "idle", score: 0, hi: 100 },
    }),
    { kind: "hide" },
  );
});

test("a game reopened after the reply survives a reconnect and the next run", () => {
  const reopened = { ...base, inRun: false, shown: "play" as const, game: playing };
  assert.deepEqual(stepForRun(reopened), { kind: "keep" });
  assert.deepEqual(stepForRun({ ...reopened, running: true }), { kind: "join" });
});

test("a finished game does not stay open through the next run", () => {
  const over = { ...base, shown: "play" as const, game: { ...playing, mode: "over" as const } };
  assert.deepEqual(stepForRun({ ...over, running: true }), { kind: "wait" });
});

test("the next run clears a folded score", () => {
  assert.deepEqual(
    stepForRun({ ...base, running: true, shown: "folded", game: playing }),
    { kind: "wait" },
  );
});
