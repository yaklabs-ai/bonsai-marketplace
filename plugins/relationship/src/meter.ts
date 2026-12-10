/**
 * The relationship meter's rules, with nothing to load: how a message's tone
 * becomes a heart, and how hearts move the meter. Kept apart from the daemon
 * code so a test can run them directly.
 */

/** Tone levels the small model scores a message on, rudest first. */
export const TONE_LEVELS = [
  "Hostile or insulting: swearing at the assistant, calling it stupid or useless, contempt.",
  "Rude or curt: impatient, demanding, scolding, passive-aggressive.",
  "Neutral: a plain request or statement with no warmth or hostility.",
  "Kind: polite, says please or thanks, friendly.",
  "Sweet: warm praise, gratitude, affection or encouragement toward the assistant.",
] as const;

export const TONE_INSTRUCTIONS =
  "Someone is typing a message to their AI assistant. How do they treat the assistant in it? Judge only their tone toward the assistant, not the topic.";

/** At send: a score this far from neutral (2) moves the meter. */
export const SEND_MIN_DISTANCE = 1.1;
/** While typing: the heart can show early only when the tone is this clear. */
export const PEEK_MIN_DISTANCE = 1.5;
/** How sure the model must be for either. */
export const MIN_CONFIDENCE = 0.55;

/** Points per heart, out of 100. Four tiers of 25. */
export const HEART_POINTS = 6;
export const START_POINTS = 50;

export const TIERS = [
  "Running on Empty",
  "Partners in Crime",
  "Crazy in Love",
  "Hot Together",
] as const;

export type Heart = -1 | 0 | 1;

export function heartFor(
  score: number,
  confidence: number,
  minDistance: number,
): Heart {
  if (!(confidence >= MIN_CONFIDENCE)) return 0;
  const distance = score - 2;
  if (distance >= minDistance) return 1;
  if (distance <= -minDistance) return -1;
  return 0;
}

export function nextPoints(points: number, heart: Heart): number {
  return Math.max(0, Math.min(100, points + heart * HEART_POINTS));
}

export function tierOf(points: number): number {
  return Math.min(TIERS.length - 1, Math.floor(points / 25));
}
