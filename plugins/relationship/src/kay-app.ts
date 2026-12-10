/**
 * Relationship's daemon side: scores a message's tone with System One and
 * keeps the meter. Two endpoints:
 *  - `peek` {text}: the heart this draft would earn, only when it is clear.
 *  - `record` {id, text}: a sent message; moves the meter once per id, and
 *    says whether the tier changed.
 *
 * System One is required. Without the `systemOne.use` grant, or when it cannot
 * answer, nothing counts: the meter stays where it is.
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  heartFor,
  nextPoints,
  PEEK_MIN_DISTANCE,
  SEND_MIN_DISTANCE,
  START_POINTS,
  tierOf,
  TONE_INSTRUCTIONS,
  TONE_LEVELS,
} from "./meter.ts";
import type { Heart } from "./meter.ts";

interface Tone {
  readonly score: number;
  readonly confidence: number;
}

interface SystemOne {
  decide(
    request: {
      model: string;
      state: string;
      questions: Record<string, { type: "score"; instructions: string; criteria: readonly string[] }>;
    },
    options?: { purpose?: string; timeoutMs?: number },
  ): Promise<{ answers: Record<string, { score: number; confidence: number }> }>;
}

interface AppApi {
  readonly storage?: { readonly dataDir?: { open(): string } };
  readonly systemOne: SystemOne;
  readonly endpoints: { register(id: string, handler: (payload: unknown) => Promise<unknown>): void };
}

interface State {
  points: number;
  seen: string[];
}

interface Recorded {
  readonly heart: Heart;
  readonly points: number;
  readonly tier: number;
  /** This send changed the tier: show it. */
  readonly show: boolean;
}

const STATE_FILE = "meter.json";
const MAX_TEXT = 2000;
const MAX_SEEN = 200;

export class Meter {
  private state: State = { points: START_POINTS, seen: [] };
  private loading: Promise<void> | null = null;
  private saving: Promise<void> = Promise.resolve();
  /** The last few scores by text, so a send right after a peek costs nothing. */
  private tones = new Map<string, Promise<Tone | null>>();

  private readonly score: (text: string) => Promise<Tone | null>;
  private readonly dir: string | null;

  constructor(score: (text: string) => Promise<Tone | null>, dir: string | null) {
    this.score = score;
    this.dir = dir;
  }

  async peek(payload: unknown): Promise<{ heart: Heart }> {
    const text = textOf(payload);
    if (text === null) return { heart: 0 };
    const tone = await this.tone(text);
    return { heart: tone ? heartFor(tone.score, tone.confidence, PEEK_MIN_DISTANCE) : 0 };
  }

  async record(payload: unknown): Promise<Recorded> {
    await this.load();
    const id = (payload as { id?: unknown } | null)?.id;
    const text = textOf(payload);
    if (typeof id !== "string" || text === null || this.state.seen.includes(id)) {
      return { heart: 0, ...this.view(), show: false };
    }
    this.state.seen = [...this.state.seen, id].slice(-MAX_SEEN);
    const tone = await this.tone(text);
    // Without an answer from System One nothing counts, the tier included.
    if (tone === null) {
      await this.save();
      return { heart: 0, ...this.view(), show: false };
    }
    const before = tierOf(this.state.points);
    const heart = heartFor(tone.score, tone.confidence, SEND_MIN_DISTANCE);
    this.state.points = nextPoints(this.state.points, heart);
    const show = tierOf(this.state.points) !== before;
    await this.save();
    return { heart, ...this.view(), show };
  }

  private view(): { points: number; tier: number } {
    return { points: this.state.points, tier: tierOf(this.state.points) };
  }

  private tone(text: string): Promise<Tone | null> {
    let tone = this.tones.get(text);
    if (tone === undefined) {
      tone = this.score(text).catch(() => null);
      this.tones.set(text, tone);
      if (this.tones.size > 20) this.tones.delete(this.tones.keys().next().value as string);
    }
    return tone;
  }

  private load(): Promise<void> {
    return (this.loading ??= (async () => {
      if (!this.dir) return;
      try {
        const saved = JSON.parse(await readFile(path.join(this.dir, STATE_FILE), "utf8")) as Partial<State>;
        if (typeof saved.points === "number") this.state.points = saved.points;
        if (Array.isArray(saved.seen)) this.state.seen = saved.seen.filter((s) => typeof s === "string");
      } catch {
        /* none yet: a fresh meter */
      }
    })());
  }

  private save(): Promise<void> {
    const dir = this.dir;
    if (!dir) return Promise.resolve();
    const value = JSON.stringify(this.state);
    this.saving = this.saving.then(async () => {
      await mkdir(dir, { recursive: true });
      const file = path.join(dir, STATE_FILE);
      await writeFile(`${file}.tmp`, value);
      await rename(`${file}.tmp`, file);
    }).catch(() => undefined);
    return this.saving;
  }
}

function textOf(payload: unknown): string | null {
  const text = (payload as { text?: unknown } | null)?.text;
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  return trimmed.length === 0 ? null : trimmed.slice(0, MAX_TEXT);
}

export function systemOneScorer(systemOne: SystemOne): (text: string) => Promise<Tone | null> {
  return async (text) => {
    const { answers } = await systemOne.decide(
      {
        model: "jev",
        state: text,
        questions: { tone: { type: "score", instructions: TONE_INSTRUCTIONS, criteria: TONE_LEVELS } },
      },
      { purpose: "relationship.tone", timeoutMs: 5000 },
    );
    const tone = answers.tone;
    return tone ? { score: tone.score, confidence: tone.confidence } : null;
  };
}

export function activate(api: AppApi): void {
  const dir = api.storage?.dataDir?.open() ?? null;
  const meter = new Meter(systemOneScorer(api.systemOne), dir);
  api.endpoints.register("peek", async (payload) => meter.peek(payload));
  api.endpoints.register("record", async (payload) => meter.record(payload));
}
