import type { AnswerEvent, Session, StateDocs } from './types';

type Stamped = { updatedAt: number };

/**
 * Merge two state documents entry by entry: for each key the entry with the newest
 * `updatedAt` wins (last writer wins). Ties keep `a` (the existing value).
 * Returns the merged doc and whether `a` changed.
 */
export function mergeDoc<T extends Record<string, Stamped | undefined>>(
  a: T | undefined,
  b: T | undefined,
): { doc: T; changed: boolean } {
  const out = { ...(a ?? {}) } as Record<string, Stamped | undefined>;
  let changed = false;
  for (const [k, v] of Object.entries(b ?? {})) {
    if (!v || typeof v.updatedAt !== 'number') continue;
    const cur = out[k];
    if (!cur || v.updatedAt > cur.updatedAt) {
      out[k] = v;
      changed = true;
    }
  }
  return { doc: out as T, changed };
}

export function mergeState(
  a: Partial<StateDocs>,
  b: Partial<StateDocs>,
): { state: Partial<StateDocs>; changed: (keyof StateDocs)[] } {
  const state: Partial<StateDocs> = { ...a };
  const changed: (keyof StateDocs)[] = [];
  for (const name of ['mastery', 'pace', 'levels', 'settings'] as const) {
    if (!b[name]) continue;
    const r = mergeDoc(a[name] as never, b[name] as never);
    (state as Record<string, unknown>)[name] = r.doc;
    if (r.changed) changed.push(name);
  }
  return { state, changed };
}

/** Only the entries changed at or after `since` (for incremental pushes). */
export function entriesSince<T extends Record<string, Stamped | undefined>>(doc: T, since: number): Partial<T> {
  const out: Record<string, Stamped> = {};
  for (const [k, v] of Object.entries(doc)) if (v && v.updatedAt >= since) out[k] = v;
  return out as Partial<T>;
}

/**
 * Sessions merge by id: the copy with the newest `lastAnswerAt` wins; `closed` is sticky
 * (once either side has closed a session it stays closed).
 */
export function mergeSession(a: Session | undefined, b: Session): Session {
  if (!a) return b;
  const newer = b.lastAnswerAt > a.lastAnswerAt ? b : a;
  const closed = a.closed || b.closed;
  if (!closed) return newer;
  const end = newer.end ?? a.end ?? b.end ?? newer.lastAnswerAt;
  return { ...newer, closed: true, end: Math.max(end, newer.lastAnswerAt) };
}

export function sessionsEqual(a: Session, b: Session): boolean {
  return a.lastAnswerAt === b.lastAnswerAt && a.closed === b.closed && a.end === b.end;
}

/** Events are append-only with client UUIDs: union by id. */
export function mergeEvents(a: AnswerEvent[], b: AnswerEvent[]): AnswerEvent[] {
  const byId = new Map<string, AnswerEvent>();
  for (const e of a) byId.set(e.id, e);
  for (const e of b) if (!byId.has(e.id)) byId.set(e.id, e);
  return [...byId.values()].sort((x, y) => x.ts - y.ts);
}
