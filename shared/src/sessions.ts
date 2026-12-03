import { SESSION_CAP_MS } from './pace';
import type { Device, Op, Session, TypeKey, TypeStats } from './types';

/** Coming back after this long without answering starts a new session. */
export const SESSION_GAP_MS = 30 * 60 * 1000;

export function newSession(id: string, now: number, device?: Device): Session {
  return {
    id,
    start: now,
    end: null,
    lastAnswerAt: now,
    closed: false,
    stats: {},
    streak: 0,
    best: 0,
    levels: {},
    device,
  };
}

export function closeSession(s: Session): Session {
  if (s.closed) return s;
  return { ...s, closed: true, end: s.lastAnswerAt };
}

/** True if an open session has gone stale (no answers for 30 minutes). */
export function isStale(s: Session | null | undefined, now: number): boolean {
  return !!s && !s.closed && now - s.lastAnswerAt >= SESSION_GAP_MS;
}

/**
 * Before recording an answer: returns the session the answer belongs to.
 * If the open one is stale it is closed at its last answer time and a new one is opened.
 * Sessions only ever start with an answer, so there are no empty sessions.
 */
export function sessionForAnswer(
  open: Session | null,
  now: number,
  makeId: () => string,
  device?: Device,
): { session: Session; closed: Session | null } {
  if (open && !open.closed && !isStale(open, now)) return { session: open, closed: null };
  const closed = open && !open.closed ? closeSession(open) : null;
  return { session: newSession(makeId(), now, device), closed };
}

export interface SessionAnswer {
  type: TypeKey;
  correct: boolean;
  ms: number;
  atPace: boolean;
  now: number;
  /** table type + 1-based level (null in free mode) */
  level?: { op: Op; level: number | null };
}

export function recordInSession(s: Session, ans: SessionAnswer): Session {
  const prev = s.stats[ans.type] ?? { n: 0, c: 0, t: 0, fast: 0 };
  const st: TypeStats = { ...prev, n: prev.n + 1 };
  let streak = s.streak;
  let best = s.best;
  if (ans.correct) {
    st.c += 1;
    st.t += Math.min(ans.ms, SESSION_CAP_MS);
    if (ans.atPace) st.fast += 1;
    streak += 1;
    best = Math.max(best, streak);
  } else streak = 0;
  const levels = ans.level ? { ...s.levels, [ans.level.op]: ans.level.level } : s.levels;
  return {
    ...s,
    stats: { ...s.stats, [ans.type]: st },
    streak,
    best,
    levels,
    lastAnswerAt: ans.now,
  };
}

export function sessionTotals(s: Session | null | undefined, type?: TypeKey | 'all') {
  let n = 0,
    c = 0,
    t = 0,
    fast = 0;
  if (s)
    for (const [k, st] of Object.entries(s.stats)) {
      if (!st || (type && type !== 'all' && k !== type)) continue;
      n += st.n;
      c += st.c;
      t += st.t;
      fast += st.fast;
    }
  return { n, c, t, fast, avg: c ? t / c : null, acc: n ? c / n : null };
}
