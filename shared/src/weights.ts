import type { MasteryEntry } from './types';

/** How likely a fact is to be asked next. */
export function factWeight(m: MasteryEntry | undefined, p: number | null): number {
  if (!m || m.deleted) return 4; // unseen
  if (m.last === 0) return 10; // missed last time
  if (!p || !m.t) {
    // not enough data yet
    if (m.last === 1) return 3;
    return m.streak >= 3 ? 0.4 : 1.5;
  }
  const ratio = m.t / p; // 1.0 = your normal speed, 1.25 = 25% slower
  let w = Math.pow(ratio, 6);
  if (m.last === 1) w *= 1.5;
  if (m.streak >= 3 && ratio < 1.1) w *= 0.5;
  if (m.errs) w *= 1 + 0.3 * Math.min(m.errs, 3);
  return Math.max(0.25, Math.min(10, w));
}

export interface PoolItem {
  key: string;
  w: number;
}

/**
 * Weighted random pick that never repeats any of the last 3 picked keys
 * (when the pool is big enough to allow it).
 */
export function pickWeighted<T extends PoolItem>(
  pool: T[],
  recent: string[],
  rng: () => number = Math.random,
): T | null {
  if (!pool.length) return null;
  const gap = Math.min(3, pool.length - 1);
  const banned = new Set(gap > 0 ? recent.slice(-gap) : []);
  const candidates = pool.filter((p) => !banned.has(p.key));
  const use = candidates.length ? candidates : pool;
  const total = use.reduce((s, p) => s + p.w, 0);
  let r = rng() * total;
  for (const p of use) {
    r -= p.w;
    if (r <= 0) return p;
  }
  return use[use.length - 1];
}
