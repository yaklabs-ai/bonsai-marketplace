/**
 * Relationship in the chat. Nothing shows at rest.
 *  - After a send whose tone is clear, a + or − heart pops at the right end of
 *    the strip above the message box.
 *  - A send that changes the tier pops the new tier beside it, after the heart.
 *  - Now and then, a settled draft whose tone is very clear shows the heart
 *    sending it would earn or cost, beside the send button.
 *  - A heart that lands makes a sound.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ComponentType } from "react";
import { useExtensionData, useSessionSelector } from "@bonsai/frontend-sdk";

import { HeartIcon, TierPill } from "./hearts.tsx";
import { TIERS } from "./meter.ts";
import type { Heart } from "./meter.ts";

const PLUGIN_ID = "com.yaklabs.relationship";
const endpoint = (id: string) => ({ pluginId: PLUGIN_ID, name: `relationship.${id}` });

/** A draft is read after this long without typing. */
const PEEK_PAUSE_MS = 1200;
const PEEK_MIN_CHARS = 15;
/** How often a settled draft gets an early look: the rest never reach the model. */
const PEEK_CHANCE = 0.35;
const POP_MS = 2200;
const TIER_POP_MS = 3800;
/** The tier follows the heart by this much. */
const TIER_LAG_MS = 450;

const KEYFRAMES = `@keyframes relationship-pop{0%{transform:translateY(6px) scale(.4);opacity:0}12%{transform:translateY(0) scale(1.12);opacity:1}22%{transform:scale(1)}82%{opacity:1}100%{transform:translateY(-8px);opacity:0}}
@keyframes relationship-in{0%{transform:scale(.3);opacity:0}60%{transform:scale(1.2);opacity:1}100%{transform:scale(1)}}
@media (prefers-reduced-motion: reduce){@keyframes relationship-pop{0%,90%{opacity:1}100%{opacity:0}}@keyframes relationship-in{0%,100%{opacity:1}}}`;

// ---------------------------------------------------------------------------
// The sound a heart makes: a soft heartbeat thump, then two notes that rise
// for a + heart and fall for a − heart. Synthesized, so there is no audio file.

let audio: AudioContext | null = null;
function chime(heart: Heart): void {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
    const ctx = audio;
    const t0 = ctx.currentTime + 0.01;
    const tone = (freq: number, at: number, length: number, peak: number, type: OscillatorType, bend = 1) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, at);
      if (bend !== 1) osc.frequency.exponentialRampToValueAtTime(freq * bend, at + length);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(peak, at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + length + 0.05);
    };
    tone(95, t0, 0.16, 0.35, "sine", 0.6);
    const notes = heart > 0 ? [784, 1175] : [523, 392];
    notes.forEach((freq, i) =>
      tone(freq, t0 + 0.09 + i * 0.09, heart > 0 ? 0.34 : 0.3, 0.09, heart > 0 ? "triangle" : "sine", heart > 0 ? 1 : 0.94),
    );
  } catch {
    // No sound is fine.
  }
}

// ---------------------------------------------------------------------------
// The pop, shared by every chat's strip

interface Pop {
  readonly heart: Heart;
  /** The tier, when this send shows it. */
  readonly tier: number | null;
  readonly key: number;
}
let pop: Pop | null = null;
const listeners = new Set<() => void>();
function setPop(next: Pop): void {
  pop = next;
  for (const l of listeners) l();
}
function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
const usePop = () => useSyncExternalStore(subscribe, () => pop, () => pop);

// ---------------------------------------------------------------------------
// After a send, above the message box

type Item = { readonly type?: string; readonly role?: string; readonly id?: string; readonly text?: string; readonly clientIntentId?: string };

const typed = (item: Item | undefined): boolean =>
  item?.type === "message" && item.role === "user" && item.clientIntentId !== undefined && item.id !== undefined;

/** The newest message the person sent, typed by hand, as "id, text". A shape change reads as none. */
function lastSent(slice: { readonly agentState?: { readonly items?: readonly Item[] } }): string | null {
  const items = slice.agentState?.items ?? [];
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (typed(item)) return `${item?.id}\u0000${item?.text ?? ""}`;
  }
  return null;
}

const isRunning = (slice: { readonly agentState?: { readonly run?: { readonly status?: string } } }): boolean =>
  slice.agentState?.run?.status === "running";

function RelationshipPop({ sessionId }: { readonly sessionId: string }): React.JSX.Element | null {
  const sent = useSessionSelector(sessionId, lastSent);
  const running = useSessionSelector(sessionId, isRunning);
  // What was already there when the chat opened never counts, unless it is the
  // message being answered right now (the first message of a new chat).
  const baseline = useRef<string | null | undefined>(undefined);
  if (baseline.current === undefined) baseline.current = running ? null : sent;
  const fresh = sent !== null && sent !== baseline.current ? sent : null;

  const current = usePop();
  const [shown, setShown] = useState<Pop | null>(null);
  useEffect(() => {
    if (current === null) return undefined;
    setShown(current);
    const t = setTimeout(() => setShown(null), current.tier === null ? POP_MS : TIER_POP_MS);
    return () => clearTimeout(t);
  }, [current]);

  const record = fresh !== null ? <Record key={fresh} sent={fresh} /> : null;
  if (shown === null) return record;
  const ms = shown.tier === null ? POP_MS : TIER_POP_MS;
  const lag = shown.heart !== 0 && shown.tier !== null ? TIER_LAG_MS : 0;
  const label = [
    shown.heart > 0 ? "Relationship up" : shown.heart < 0 ? "Relationship down" : null,
    shown.tier !== null ? TIERS[shown.tier] : null,
  ].filter(Boolean).join(": ");
  return (
    <>
      {record}
      <style>{KEYFRAMES}</style>
      <span key={shown.key} role="status" aria-label={label} style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {shown.tier !== null && (
          <span style={{ display: "flex", animation: `relationship-pop ${ms - lag}ms ease-out ${lag}ms both` }}>
            <TierPill tier={shown.tier} />
          </span>
        )}
        {shown.heart !== 0 && (
          <span style={{ display: "flex", animation: `relationship-pop ${ms}ms ease-out forwards` }}>
            <HeartIcon name={shown.heart > 0 ? "add" : "minus"} size={32} />
          </span>
        )}
      </span>
    </>
  );
}

/** Scores one sent message, once. */
function Record({ sent }: { readonly sent: string }): null {
  const [id, ...rest] = sent.split("\u0000") as [string, ...string[]];
  const { data } = useExtensionData<{ heart: Heart; tier: number; show: boolean }>(endpoint("record"), {
    id,
    text: rest.join("\u0000"),
  });
  useEffect(() => {
    if (!data || (data.heart === 0 && !data.show)) return;
    setPop({ heart: data.heart, tier: data.show ? data.tier : null, key: Date.now() });
    if (data.heart !== 0) chime(data.heart);
  }, [data]);
  return null;
}

// ---------------------------------------------------------------------------
// Before a send: the heart beside the send button

/** A stable coin per draft, so retyping the same words gives the same answer. */
function rolls(text: string): boolean {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000 < PEEK_CHANCE;
}

function DraftPeek({ draft }: { readonly draft: string }): React.JSX.Element | null {
  const [settled, setSettled] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setSettled(draft.trim()), PEEK_PAUSE_MS);
    return () => clearTimeout(t);
  }, [draft]);
  if (settled.length < PEEK_MIN_CHARS || settled !== draft.trim() || !rolls(settled)) return null;
  return <Peek key={settled} text={settled} />;
}

function Peek({ text }: { readonly text: string }): React.JSX.Element | null {
  const { data } = useExtensionData<{ heart: Heart }>(endpoint("peek"), { text });
  if (!data || data.heart === 0) return null;
  return (
    <span
      role="note"
      aria-label={data.heart > 0 ? "Sending this earns a heart" : "Sending this costs a heart"}
      style={{ display: "inline-flex", alignItems: "center", padding: "0 2px" }}
    >
      <style>{KEYFRAMES}</style>
      <span style={{ display: "inline-block", animation: "relationship-in 320ms ease-out both" }}>
        <HeartIcon name={data.heart > 0 ? "add" : "minus"} size={30} />
      </span>
    </span>
  );
}

// ---------------------------------------------------------------------------

interface Slots {
  readonly registerPinnedInfo?: (
    descriptor: { readonly id: string; readonly order?: number; readonly side?: "start" | "end" },
    component: ComponentType<{ readonly sessionId: string }>,
  ) => { dispose(): void };
  readonly registerComposerInputAccessory?: (
    descriptor: { readonly id: string; readonly title: string; readonly order?: number; readonly supportsSessionless?: boolean },
    component: ComponentType<{ readonly draft: string }>,
  ) => { dispose(): void };
}

export default function activate(api: { readonly slots: Slots }): { dispose(): void } {
  const parts = [
    api.slots.registerPinnedInfo?.({ id: "relationship", order: 90, side: "end" }, RelationshipPop),
    api.slots.registerComposerInputAccessory?.(
      { id: "relationship-peek", title: "Relationship", order: 90, supportsSessionless: true },
      DraftPeek,
    ),
  ];
  return { dispose: () => parts.forEach((p) => p?.dispose()) };
}
