import type { MasteryEntry, Op, PaceDoc } from './types';

/** Before a personal pace exists, anything under this counts as fast. */
export const FAST_MS = 3000;
/** Pace needs at least this many correct answers. */
export const PACE_MIN_SAMPLES = 8;
/** Pace is the median of the last N correct times. */
export const PACE_WINDOW = 40;
/** Cap for a single answer before a pace exists. */
export const PRE_PACE_CAP_MS = 10_000;
/** Session sums cap each correct time at this. */
export const SESSION_CAP_MS = 10_000;

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = values.slice().sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

/** Personal pace = median of the last 40 correct times (needs ≥ 8), else null. */
export function paceFromTimes(times: number[] | undefined): number | null {
  if (!times || times.length < PACE_MIN_SAMPLES) return null;
  return median(times.slice(-PACE_WINDOW));
}
export function pace(doc: PaceDoc, op: Op): number | null {
  return paceFromTimes(doc[op]?.times);
}

/** Answers slower than this count as slow: min(3000 ms, pace × 1.2). */
export function fastLimitFromPace(p: number | null): number {
  return p ? Math.min(FAST_MS, p * 1.2) : FAST_MS;
}
export function fastLimit(doc: PaceDoc, op: Op): number {
  return fastLimitFromPace(pace(doc, op));
}

/** Cap a time at 3 × pace (or 10 s before a pace exists) so "I looked away" outliers don't count. */
export function capTime(ms: number, p: number | null): number {
  return Math.min(ms, p ? p * 3 : PRE_PACE_CAP_MS);
}

export function pushPaceTime(times: number[] | undefined, capped: number): number[] {
  const next = (times ?? []).concat(capped);
  return next.length > PACE_WINDOW ? next.slice(next.length - PACE_WINDOW) : next;
}

export interface AnswerOutcome {
  entry: MasteryEntry;
  atPace: boolean;
  capped: number;
  pace: number | null;
  limit: number;
}

/**
 * Update a fact's memory for one answer. Pure: returns the new entry.
 * `p` is the pace *before* this answer.
 */
export function applyAnswer(
  prev: MasteryEntry | undefined,
  correct: boolean,
  ms: number,
  p: number | null,
  now: number,
): AnswerOutcome {
  const base: MasteryEntry =
    prev && !prev.deleted ? { ...prev } : { seen: 0, streak: 0, last: 0, updatedAt: now };
  delete base.deleted;
  const limit = fastLimitFromPace(p);
  const capped = capTime(ms, p);
  base.seen += 1;
  base.updatedAt = now;
  let atPace = false;
  if (!correct) {
    base.last = 0;
    base.streak = 0;
    base.errs = (base.errs ?? 0) + 1;
  } else {
    base.t = base.t ? 0.5 * base.t + 0.5 * capped : capped;
    atPace = ms < limit;
    if (base.errs && atPace) base.errs = Math.max(0, base.errs - 0.5);
    if (atPace) {
      base.last = 2;
      base.streak += 1;
    } else {
      base.last = 1;
      base.streak = 0;
    }
  }
  return { entry: base, atPace, capped, pace: p, limit };
}
