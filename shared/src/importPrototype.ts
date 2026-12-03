import { clampLevel } from './levels';
import { PACE_WINDOW } from './pace';
import type {
  LastResult,
  LevelsDoc,
  MasteryDoc,
  Op,
  PaceDoc,
  PrototypeExport,
  Session,
  SettingsEntry,
  StateDocs,
  TypeKey,
} from './types';
import { DEFAULT_SETTINGS } from './types';

const isOp = (x: string): x is Op => x === '+' || x === '−' || x === '×';
const isType = (x: string): x is TypeKey => isOp(x) || x === 'chain';

export function parsePrototypeExport(text: string): PrototypeExport {
  let data: unknown;
  try {
    data = JSON.parse(text.trim());
  } catch {
    throw new Error("That doesn't look like JSON. Paste the whole text from “Copy my data”.");
  }
  if (!data || typeof data !== 'object' || (data as { version?: unknown }).version !== 1)
    throw new Error('Unrecognised data: expected the prototype export (version 1).');
  return data as PrototypeExport;
}

export interface ImportResult {
  state: StateDocs;
  sessions: Session[];
  counts: { facts: number; sessions: number; paceTypes: number };
}

/**
 * Merge prototype data into the current state.
 *  - mastery: imported fact used if missing locally or practised more (higher `seen`)
 *  - pace: imported times used where local has fewer samples
 *  - levels: the higher level wins
 *  - sessions: added (aggregate stats only, no per-answer events) if the id isn't known
 */
export function importPrototype(
  data: PrototypeExport,
  current: StateDocs,
  existingSessionIds: Set<string>,
  now: number,
): ImportResult {
  const mastery: MasteryDoc = { ...current.mastery };
  let facts = 0;
  for (const [key, m] of Object.entries(data.mastery ?? {})) {
    const [op] = key.split('|');
    if (!isOp(op) || !m) continue;
    const local = mastery[key];
    const seen = Number(m.seen) || 0;
    if (local && !local.deleted && local.seen >= seen) continue;
    const last = ([0, 1, 2].includes(Number(m.last)) ? Number(m.last) : 0) as LastResult;
    mastery[key] = {
      seen,
      streak: Number(m.streak) || 0,
      last,
      ...(m.t ? { t: Number(m.t) } : {}),
      ...(m.errs ? { errs: Number(m.errs) } : {}),
      updatedAt: now,
    };
    facts++;
  }

  const pace: PaceDoc = { ...current.pace };
  let paceTypes = 0;
  for (const [op, times] of Object.entries(data.pace ?? {})) {
    if (!isOp(op) || !Array.isArray(times)) continue;
    const clean = times.map(Number).filter((x) => x > 0 && isFinite(x)).slice(-PACE_WINDOW);
    if ((pace[op]?.times.length ?? 0) >= clean.length) continue;
    pace[op] = { times: clean, updatedAt: now };
    paceTypes++;
  }

  const levels: LevelsDoc = { ...current.levels };
  const max = current.settings.settings?.max ?? DEFAULT_SETTINGS.max;
  for (const [op, idx] of Object.entries(data.levels ?? {})) {
    if (!isOp(op) || typeof idx !== 'number') continue;
    const v = clampLevel(idx, max);
    if ((levels[op]?.idx ?? -1) < v) levels[op] = { idx: v, updatedAt: now };
  }

  const base = current.settings.settings ?? { ...DEFAULT_SETTINGS, updatedAt: 0 };
  const settings: SettingsEntry = { ...base, updatedAt: now };
  if (data.prog === 'levels' || data.prog === 'free') settings.prog = data.prog;
  if (Array.isArray(data.tsel) && data.tsel.length) settings.tsel = data.tsel.map(Number).filter((n) => n >= 1);

  const sessions: Session[] = [];
  for (const s of data.sessions ?? []) {
    if (!s || typeof s.id !== 'string' || existingSessionIds.has(s.id) || !s.start) continue;
    const stats: Session['stats'] = {};
    for (const [k, st] of Object.entries(s.stats ?? {}))
      if (isType(k) && st) stats[k] = { n: +st.n || 0, c: +st.c || 0, t: +st.t || 0, fast: +st.fast || 0 };
    const levelsReached: Session['levels'] = {};
    for (const [k, v] of Object.entries(s.levels ?? {})) if (isOp(k)) levelsReached[k] = v ?? null;
    const last = s.last || s.start;
    sessions.push({
      id: s.id,
      start: s.start,
      lastAnswerAt: last,
      end: s.end ?? last,
      closed: true,
      stats,
      streak: 0,
      best: s.best ?? 0,
      levels: levelsReached,
      imported: true,
    });
  }

  return {
    state: { mastery, pace, levels, settings: { settings } },
    sessions,
    counts: { facts, sessions: sessions.length, paceTypes },
  };
}
