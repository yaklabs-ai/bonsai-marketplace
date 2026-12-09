/**
 * Yak Runner while you wait: a strip just above the message box. Once a turn
 * has worked for WAIT_MS, Yako stands there; a click or Space opens the strip
 * into the runner. When the reply lands a game in progress pauses and folds to
 * Yako with the score until the next send; a Yako who was only waiting leaves.
 *
 * Keys reach the game only while its canvas has focus. The game pauses when
 * the canvas loses it, and the canvas lets go of focus when the strip folds,
 * so Space in the message box still dictates.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ComponentType } from "react";
import {
  useSessionProjectionSync,
  useSessionSelector,
} from "@bonsai/frontend-sdk";

import { createYakRunner, YAK_RUNNER_HEIGHT } from "./game.ts";
import { HIDDEN, stepForRun, WAIT_MS, waitStore } from "./wait.ts";
import type { Phase, WaitStore } from "./wait.ts";

/** Idle and folded show Yako's rows of the strip, 84 to 134. */
const CROP_TOP = 84;
const CROP_HEIGHT = 50;
/** Where the folded score starts: just right of Yako. */
const SCORE_LEFT = 84;
/** The strip's 2px frame on each side. */
const FRAME = 4;
const MOTION = "var(--kay-duration-slow, 300ms) var(--kay-ease-out, ease-out)";

// Bonsai's chat state, typed by hand (the app has no SDK types): a shape change
// reads as "not working" instead of crashing the strip in every chat.
const isRunning = (slice: {
  readonly agentState?: { readonly run?: { readonly status?: string } };
}): boolean => slice.agentState?.run?.status === "running";

function readInk(): string {
  return getComputedStyle(document.documentElement)
    .getPropertyValue("--kay-color-text-primary")
    .trim();
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

export function YakRunnerWait({
  sessionId,
}: {
  readonly sessionId: string;
}): React.JSX.Element | null {
  const running = useSessionSelector(sessionId, isRunning);
  const live = useSessionProjectionSync(sessionId).status === "live";
  const store = waitStore(sessionId);
  const phase = useSyncExternalStore(
    store.subscribe,
    () => store.phase,
    () => store.phase,
  );

  useEffect(() => {
    const game = store.game;
    const step = stepForRun({
      running,
      live,
      inRun: store.inRun,
      shown: store.phase.kind,
      game:
        game === null
          ? null
          : { mode: game.mode, score: game.score, hi: game.hi },
    });
    if (step.kind === "wait") {
      store.setInRun(true);
      store.set(HIDDEN);
      const timer = setTimeout(() => store.set({ kind: "idle" }), WAIT_MS);
      return () => clearTimeout(timer);
    }
    if (step.kind === "join") {
      store.setInRun(true);
    } else if (step.kind === "fold") {
      store.setInRun(false);
      game?.fold();
      store.set({ kind: "folded", score: step.score, hi: step.hi });
    } else if (step.kind === "hide") {
      store.setInRun(false);
      store.set(HIDDEN);
    }
    return undefined;
  }, [store, running, live]);

  if (phase.kind === "hidden") return null;
  return <YakRunnerStrip store={store} phase={phase} />;
}

function YakRunnerStrip({
  store,
  phase,
}: {
  readonly store: WaitStore;
  readonly phase: Exclude<Phase, { kind: "hidden" }>;
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const inkRef = useRef("");
  // `width: null` is full width, for a host without the rail to measure.
  const [box, setBox] = useState<{ width: number | null; shift: number } | undefined>(undefined);
  const measured = box !== undefined;

  // The strip lines up with the message box: the rail's content edges, less
  // whatever else shares its line (the Aside pill at the far end), so nothing
  // is pushed past the message box. The item the strip sits in is only as
  // wide as its content, so the rail is measured instead.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (root == null) return undefined;
    const rail = root.closest<HTMLElement>(".chat-stream-rail");
    // Bonsai's rail is not a public contract: without it the strip still plays,
    // at the width it is given.
    if (rail == null) {
      setBox({ width: null, shift: 0 });
      return undefined;
    }
    // The pills' row: a strip this wide always starts a line of it, so the
    // shift only cancels the row's inner padding. Measured from the row, not
    // from where the strip sits now, which moves while the rail rearranges.
    const row = root.closest<HTMLElement>(".pinned-info-row") ?? root.parentElement ?? root;
    const others = Array.from(rail.children).filter(
      (child): child is HTMLElement => child instanceof HTMLElement && !child.contains(root),
    );
    const measure = () => {
      const railBox = rail.getBoundingClientRect();
      const css = getComputedStyle(rail);
      const gap = parseFloat(css.columnGap) || 0;
      const left = railBox.left + (parseFloat(css.paddingLeft) || 0);
      const right = railBox.right - (parseFloat(css.paddingRight) || 0);
      const lineStart =
        row.getBoundingClientRect().left + (parseFloat(getComputedStyle(row).paddingLeft) || 0);
      let taken = 0;
      for (const other of others) {
        // An empty end group still has its inset but no height: not taken.
        const { width, height } = other.getBoundingClientRect();
        if (width > 0 && height > 0) taken += width + gap;
      }
      const next = {
        width: Math.max(0, Math.floor(right - left - taken - FRAME)),
        shift: Math.round(left - lineStart),
      };
      // The row resizes every frame while the strip opens or folds; only a
      // real change re-renders.
      setBox((prev) =>
        prev !== undefined && prev.width === next.width && prev.shift === next.shift
          ? prev
          : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(rail);
    observer.observe(row);
    for (const other of others) observer.observe(other);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || !measured) return undefined;
    // The theme's ink, read once and again only when the theme changes: the
    // game asks for it every frame, and computed style is not a per-frame read.
    inkRef.current = readInk();
    const game = createYakRunner(canvas, {
      ink: () => inkRef.current,
      onStart: () => store.set({ kind: "play" }),
      onUnfold: () => store.set({ kind: "play" }),
    });
    store.attach(game);
    // Remounted on a folded strip (the chat was rebuilt): draw it folded too.
    if (store.phase.kind === "folded") game.fold();
    const themeObserver = new MutationObserver(() => {
      inkRef.current = readInk();
      game.redraw();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-kay-theme", "data-color-scheme"],
    });
    return () => {
      themeObserver.disconnect();
      game.destroy();
      store.detach(game);
    };
  }, [store, measured]);

  const open = phase.kind === "play";
  const folded = phase.kind === "folded";
  const still = prefersReducedMotion();

  return (
    <div
      ref={rootRef}
      data-yak-runner={phase.kind}
      onPointerDownCapture={folded ? () => store.game?.resume() : undefined}
      style={{
        position: "relative",
        width: box?.width ?? "100%",
        marginLeft: box?.shift ?? 0,
        minWidth: 0,
        overflow: "hidden",
        boxSizing: "content-box",
        height: open ? YAK_RUNNER_HEIGHT : CROP_HEIGHT,
        // Open, the strip sits in a 2px stroked rounded frame.
        border: `2px solid ${open ? "var(--kay-color-border-focus)" : "transparent"}`,
        borderRadius: 16,
        // Clear of the message box's top edge in every state.
        marginBottom: 8,
        cursor: "pointer",
        transition: still
          ? "none"
          : `height ${MOTION}, border-color ${MOTION}`,
      }}
    >
      <canvas
        ref={canvasRef}
        tabIndex={0}
        aria-label="Yak Runner"
        style={{
          display: "block",
          width: "100%",
          height: YAK_RUNNER_HEIGHT,
          imageRendering: "pixelated",
          borderRadius: 16,
          outline: "none",
          cursor: "pointer",
          transform: open ? "none" : `translateY(-${CROP_TOP}px)`,
          transition: still ? "none" : `transform ${MOTION}`,
        }}
      />
      {folded && (
        <div
          style={{
            position: "absolute",
            left: SCORE_LEFT,
            bottom: 6,
            display: "flex",
            alignItems: "baseline",
            gap: 10,
            fontSize: 13,
            lineHeight: "16px",
            color: "var(--kay-color-text-secondary)",
            fontVariantNumeric: "tabular-nums",
            pointerEvents: "none",
          }}
        >
          <b style={{ fontWeight: 600, color: "var(--kay-color-text-primary)" }}>
            {phase.score.toLocaleString()}
          </b>
          {phase.hi > phase.score && <span>Best {phase.hi.toLocaleString()}</span>}
        </div>
      )}
    </div>
  );
}

interface PinnedInfoSlots {
  readonly registerPinnedInfo?: (
    descriptor: { readonly id: string; readonly order?: number; readonly side?: "start" | "end" },
    component: ComponentType<{ readonly sessionId: string }>,
  ) => { dispose(): void };
}

/**
 * Bonsai calls this when the app is turned on; turning it off disposes it. The
 * strip goes last on the start of the rail above the message box, after
 * Bonsai's own pills.
 */
export default function activate(api: { readonly slots: PinnedInfoSlots }): {
  dispose(): void;
} {
  if (api.slots.registerPinnedInfo === undefined)
    return { dispose: () => undefined };
  return api.slots.registerPinnedInfo(
    { id: "yak-runner", order: 100, side: "start" },
    YakRunnerWait,
  );
}
