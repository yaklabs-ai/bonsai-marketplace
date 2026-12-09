/**
 * The phase of one chat's Yak Runner wait, and how a change in the chat's run
 * moves it. Renderer-local and ephemeral: nothing here is saved or sent.
 *
 *  - A run has worked for WAIT_MS: Yako shows (idle).
 *  - A click or Space starts the game (play).
 *  - The run ends: a game in progress or over folds to its score, which stays
 *    until the next send; a Yako who was only waiting leaves.
 *  - A projection that reconnects mid-run keeps the game. A new run starts a
 *    fresh wait, except when a game is open and not over: it stays, and that
 *    run's reply folds it. A run Bonsai starts by itself (a background task
 *    finishing) then cannot throw away a game someone is playing, and a
 *    finished game does not sit open through the next turn.
 */
import type { YakRunnerMode } from "./game.ts";

/** How long a turn works before Yako shows up. A quick answer never sees him. */
export const WAIT_MS = 15_000;

export type Phase =
  | { readonly kind: "hidden" }
  | { readonly kind: "idle" }
  | { readonly kind: "play" }
  | { readonly kind: "folded"; readonly score: number; readonly hi: number };

export const HIDDEN: Phase = { kind: "hidden" };

export interface RunFacts {
  /** The chat's run is working. */
  readonly running: boolean;
  /** The chat's live view is connected; otherwise `running` may be stale. */
  readonly live: boolean;
  /** This wait has seen its run start and not yet seen it end. */
  readonly inRun: boolean;
  /** What the row shows now. */
  readonly shown: Phase["kind"];
  /** The mounted game, if the row is on screen. */
  readonly game: {
    readonly mode: YakRunnerMode;
    readonly score: number;
    readonly hi: number;
  } | null;
}

export type RunStep =
  /** Nothing changes. */
  | { readonly kind: "keep" }
  /** A new run: hide whatever the last wait left and start the clock. */
  | { readonly kind: "wait" }
  /** A new run while the game is open: it stays, and this run's end folds it. */
  | { readonly kind: "join" }
  /** The run ended with a game started: fold it to its score. */
  | { readonly kind: "fold"; readonly score: number; readonly hi: number }
  /** The run ended with Yako only waiting: he leaves. */
  | { readonly kind: "hide" };

export function stepForRun(facts: RunFacts): RunStep {
  const { running, live, inRun, shown, game } = facts;
  if (!live) return { kind: "keep" };
  if (running) {
    if (inRun && (shown === "idle" || shown === "play")) return { kind: "keep" };
    if (shown === "play" && game?.mode !== "over") return { kind: "join" };
    return { kind: "wait" };
  }
  // Seen once already: a reconnect after the reply must not fold a game the
  // person reopened.
  if (!inRun) return { kind: "keep" };
  if (game !== null && game.mode !== "idle")
    return { kind: "fold", score: game.score, hi: game.hi };
  return { kind: "hide" };
}

export interface WaitGame {
  readonly mode: YakRunnerMode;
  readonly score: number;
  readonly hi: number;
  fold(): void;
  resume(): void;
}

export interface WaitStore {
  readonly phase: Phase;
  readonly game: WaitGame | null;
  readonly inRun: boolean;
  setInRun(inRun: boolean): void;
  set(phase: Phase): void;
  attach(game: WaitGame): void;
  detach(game: WaitGame): void;
  readonly subscribe: (listener: () => void) => () => void;
}

const stores = new Map<string, WaitStore>();

/** One store per chat, so two chats wait independently. */
export function waitStore(sessionId: string): WaitStore {
  let store = stores.get(sessionId);
  if (store !== undefined) return store;
  const listeners = new Set<() => void>();
  let phase: Phase = HIDDEN;
  let game: WaitGame | null = null;
  let inRun = false;
  store = {
    get phase() {
      return phase;
    },
    get game() {
      return game;
    },
    get inRun() {
      return inRun;
    },
    setInRun(next) {
      inRun = next;
    },
    set(next) {
      if (phase === next) return;
      phase = next;
      for (const listener of listeners) listener();
    },
    attach(next) {
      game = next;
    },
    detach(gone) {
      if (game === gone) game = null;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  stores.set(sessionId, store);
  return store;
}
