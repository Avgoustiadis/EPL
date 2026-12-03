import { factKey, fmtNum } from './format';
import type { MasteryDoc, Op } from './types';

/** 1–2, 1–3, … 1–max, then −1 only, −2 only, … −max only. With max=12 → 23 levels. */
export function levelList(max: number): number[][] {
  const L: number[][] = [];
  for (let n = 2; n <= max; n++) L.push(Array.from({ length: n }, (_, i) => i + 1));
  for (let k = 1; k <= max; k++) L.push([-k]);
  return L;
}

export function clampLevel(idx: number, max: number): number {
  const n = levelList(max).length;
  return Math.max(0, Math.min(n - 1, idx | 0));
}

export function describeLevel(set: number[]): string {
  if (set.length === 1) return set[0] < 0 ? `table ${fmtNum(set[0])} only` : `table ${set[0]}`;
  return `tables 1–${set[set.length - 1]}`;
}

export interface LevelStatus {
  ready: number;
  total: number;
  passed: boolean;
}

/**
 * A level is passed when every fact in it has streak ≥ 2, wasn't missed last time,
 * and its smoothed time is within the fast limit (at the current pace).
 */
export function levelStatus(
  set: number[],
  op: Op,
  max: number,
  mastery: MasteryDoc,
  p: number | null,
  limit: number,
): LevelStatus {
  let ready = 0;
  let total = 0;
  for (const a of set)
    for (let b = 1; b <= max; b++) {
      total++;
      const m = mastery[factKey(op, a, b)];
      if (m && !m.deleted && m.last !== 0 && m.streak >= 2 && (!p || !m.t || m.t <= limit)) ready++;
    }
  return { ready, total, passed: total > 0 && ready === total };
}

/** Level-up banner snooze: declining hides the banner for 30 answers. */
export const LEVEL_SNOOZE_ANSWERS = 30;
export function isSnoozed(declinedAt: number | undefined, answeredCount: number): boolean {
  return declinedAt !== undefined && answeredCount - declinedAt < LEVEL_SNOOZE_ANSWERS;
}
