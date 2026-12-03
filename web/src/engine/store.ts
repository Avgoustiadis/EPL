import {
  activeTables,
  applyAnswer,
  chainProgress,
  clampLevel,
  closeSession as closeSessionPure,
  DEFAULT_SETTINGS,
  fastLimitFromPace,
  importPrototype as importPrototypePure,
  makeChainQuestion,
  makeTableQuestion,
  mergeSession,
  mergeState,
  pace as paceOf,
  parsePrototypeExport,
  pushPaceTime,
  recordInSession,
  sessionForAnswer,
  sessionTotals,
  type AnswerEvent,
  type LevelsDoc,
  type MasteryDoc,
  type Op,
  type PaceDoc,
  type PublicUser,
  type Question,
  type Session,
  type Settings,
  type StateDocs,
  type SyncResponse,
  type TypeKey,
} from '@qat/shared';
import { useSyncExternalStore } from 'react';
import { localDb, openLocalDb, type StoredEvent } from '../lib/db';
import { detectDevice, uuid } from '../lib/util';

// ---------------------------------------------------------------- state

export type SyncStatus = 'off' | 'guest' | 'idle' | 'syncing' | 'offline' | 'error';

export interface AppState {
  ready: boolean;
  settings: Settings;
  settingsUpdatedAt: number;
  mastery: MasteryDoc;
  pace: PaceDoc;
  levels: LevelsDoc;
  /** oldest → newest */
  sessions: Session[];
  openSessionId: string | null;
  question: Question | null;
  qid: number;
  recent: string[];
  chainRun: number;
  answeredCount: number;
  declined: Partial<Record<Op, number>>;
  user: PublicUser | null;
  sync: { status: SyncStatus; lastSyncAt: number | null; error: string | null };
  /** bumps whenever the local event log changes (stats pages reload) */
  eventsVersion: number;
}

export interface SyncMeta {
  eventCursor: number;
  sessionsSince: number;
  stateSince: number;
  lastStatePush: number;
  dirtySessions: string[];
}
const EMPTY_META: SyncMeta = { eventCursor: 0, sessionsSince: 0, stateSince: 0, lastStatePush: 0, dirtySessions: [] };

const initial = (): AppState => ({
  ready: false,
  settings: { ...DEFAULT_SETTINGS, theme: readThemePref() },
  settingsUpdatedAt: 0,
  mastery: {},
  pace: {},
  levels: {},
  sessions: [],
  openSessionId: null,
  question: null,
  qid: 0,
  recent: [],
  chainRun: 0,
  answeredCount: 0,
  declined: {},
  user: null,
  sync: { status: 'off', lastSyncAt: null, error: null },
  eventsVersion: 0,
});

let state: AppState = initial();
const listeners = new Set<() => void>();
export const getState = () => state;
export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}
export function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state), () => selector(state));
}

// ---------------------------------------------------------------- sync bookkeeping (in memory, mirrored to IDB)

export let meta: SyncMeta = { ...EMPTY_META };
/** events not yet confirmed by the server, kept in memory so pagehide can send them synchronously */
export const outbox = new Map<string, StoredEvent>();
const device = detectDevice();

export function saveMeta(patch: Partial<SyncMeta>) {
  meta = { ...meta, ...patch };
  void localDb().setKv('meta', meta);
}
function markSessionDirty(id: string) {
  if (!meta.dirtySessions.includes(id)) saveMeta({ dirtySessions: [...meta.dirtySessions, id] });
}

// ---------------------------------------------------------------- persistence helpers

const saveTimers: Record<string, ReturnType<typeof setTimeout>> = {};
function saveDoc(name: keyof StateDocs) {
  clearTimeout(saveTimers[name]);
  saveTimers[name] = setTimeout(() => void localDb().setKv(`doc:${name}`, docs()[name]), 250);
}
function flushDocs() {
  for (const name of ['mastery', 'pace', 'levels', 'settings'] as const) {
    clearTimeout(saveTimers[name]);
    void localDb().setKv(`doc:${name}`, docs()[name]);
  }
}
export function docs(): StateDocs {
  return {
    mastery: state.mastery,
    pace: state.pace,
    levels: state.levels,
    settings: state.settingsUpdatedAt ? { settings: { ...state.settings, updatedAt: state.settingsUpdatedAt } } : {},
  };
}
function readThemePref(): Settings['theme'] {
  try {
    const t = localStorage.getItem('qat_theme');
    return t === 'light' || t === 'dark' ? t : 'system';
  } catch {
    return 'system';
  }
}
export function applyTheme(pref: Settings['theme']) {
  try {
    localStorage.setItem('qat_theme', pref);
  } catch {
    /* ignore */
  }
  const dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

function putSession(s: Session) {
  setState((st) => {
    const i = st.sessions.findIndex((x) => x.id === s.id);
    const sessions = st.sessions.slice();
    if (i >= 0) sessions[i] = s;
    else {
      sessions.push(s);
      sessions.sort((a, b) => a.start - b.start);
    }
    return { sessions };
  });
  void localDb().putSession(s);
  markSessionDirty(s.id);
}

// ---------------------------------------------------------------- boot

export async function init() {
  const db = await openLocalDb();
  const [mastery, pace, levels, settingsDoc, sessions, storedMeta, user, unsynced] = await Promise.all([
    db.getKv<MasteryDoc>('doc:mastery'),
    db.getKv<PaceDoc>('doc:pace'),
    db.getKv<LevelsDoc>('doc:levels'),
    db.getKv<StateDocs['settings']>('doc:settings'),
    db.allSessions(),
    db.getKv<SyncMeta>('meta'),
    db.getKv<PublicUser>('user'),
    db.unsyncedEvents(100_000),
  ]);
  meta = { ...EMPTY_META, ...storedMeta };
  unsynced.forEach((e) => outbox.set(e.id, e));
  const s = settingsDoc?.settings;
  const settings: Settings = s ? { ...DEFAULT_SETTINGS, ...stripStamp(s) } : { ...DEFAULT_SETTINGS, theme: readThemePref() };

  // Any session still open belongs to a previous visit: leaving the page ends a session.
  const fixed = sessions.map((x) => (x.closed ? x : closeSessionPure(x)));
  const changed = fixed.filter((x, i) => x !== sessions[i]);
  if (changed.length) {
    await db.putSessions(changed);
    meta = { ...meta, dirtySessions: [...new Set([...meta.dirtySessions, ...changed.map((x) => x.id)])] };
    await db.setKv('meta', meta);
  }
  setState({
    ready: true,
    mastery: mastery ?? {},
    pace: pace ?? {},
    levels: levels ?? {},
    settings,
    settingsUpdatedAt: s?.updatedAt ?? 0,
    sessions: fixed.sort((a, b) => a.start - b.start),
    user: user ?? null,
  });
  applyTheme(settings.theme);
  nextQuestion();

  window.addEventListener('pagehide', () => {
    closeOpenSession();
    flushDocs();
  });
}

function stripStamp<T extends { updatedAt?: number }>(x: T): Omit<T, 'updatedAt'> {
  const { updatedAt: _u, ...rest } = x;
  return rest;
}

// ---------------------------------------------------------------- derived helpers

export const levelIdxFor = (st: AppState, op: Op) => clampLevel(st.levels[op]?.idx ?? 0, st.settings.max);
export const paceFor = (st: AppState, op: Op) => paceOf(st.pace, op);
export const openSession = (st: AppState) => st.sessions.find((s) => s.id === st.openSessionId) ?? null;
export const currentTypeKey = (st: AppState): TypeKey => (st.settings.mode === 'tables' ? st.settings.op : 'chain');

// ---------------------------------------------------------------- questions

export function nextQuestion() {
  const st = state;
  const set = st.settings;
  let question: Question | null;
  let recent = st.recent;
  if (set.mode === 'tables') {
    const q = makeTableQuestion({
      op: set.op,
      tables: activeTables({ prog: set.prog, levelIdx: levelIdxFor(st, set.op), max: set.max, tsel: set.tsel }),
      max: set.max,
      mastery: st.mastery,
      pace: paceFor(st, set.op),
      weakOnly: set.weakOnly,
      recent,
    });
    question = q;
    if (q) recent = [...recent, q.key].slice(-10);
  } else {
    question = makeChainQuestion({ ops: set.chainOps, count: set.chainCount, max: set.chainMax, noNeg: set.chainNoNeg });
  }
  setState({ question, recent, qid: st.qid + 1 });
}

// ---------------------------------------------------------------- answering

export interface AnswerResult {
  atPace: boolean;
  limit: number;
  chainLevelUp: number | null;
}

export function recordAnswer(input: { given: string | null; correct: boolean; skipped: boolean; ms: number }): AnswerResult {
  const st = state;
  const q = st.question;
  if (!q) return { atPace: false, limit: 0, chainLevelUp: null };
  const now = Date.now();
  const ms = Math.max(0, Math.round(input.ms));

  const { session, closed } = sessionForAnswer(openSession(st), now, uuid, device);
  if (closed) putSession(closed);

  const patch: Partial<AppState> = {};
  let event: AnswerEvent;
  let atPace: boolean;
  let limit: number;
  let chainLevelUp: number | null = null;
  let levelNote: { op: Op; level: number | null } | undefined;

  if (q.kind === 'tables') {
    const p = paceOf(st.pace, q.op);
    const out = applyAnswer(st.mastery[q.key], input.correct, ms, p, now);
    atPace = out.atPace;
    limit = out.limit;
    patch.mastery = { ...st.mastery, [q.key]: out.entry };
    if (input.correct)
      patch.pace = { ...st.pace, [q.op]: { times: pushPaceTime(st.pace[q.op]?.times, out.capped), updatedAt: now } };
    patch.answeredCount = st.answeredCount + 1;
    const level = st.settings.prog === 'levels' ? levelIdxFor(st, q.op) + 1 : null;
    levelNote = { op: q.op, level };
    event = {
      id: uuid(),
      sessionId: session.id,
      ts: now,
      mode: 'tables',
      op: q.op,
      a: q.a,
      b: q.b,
      expression: null,
      numbersCount: null,
      correctAnswer: q.answer,
      givenAnswer: input.given,
      correct: input.correct,
      skipped: input.skipped,
      ms,
      msCapped: Math.round(out.capped),
      atPace,
      paceAtTime: p == null ? null : Math.round(p),
      fastLimitAtTime: Math.round(out.limit),
      level,
      device,
    };
  } else {
    atPace = input.correct;
    limit = fastLimitFromPace(null);
    if (st.settings.chainAuto) {
      const r = chainProgress(st.chainRun, st.settings.chainCount, input.correct);
      patch.chainRun = r.run;
      if (r.leveledUp) {
        chainLevelUp = r.count;
        patch.settings = { ...st.settings, chainCount: r.count };
        patch.settingsUpdatedAt = now;
      }
    }
    event = {
      id: uuid(),
      sessionId: session.id,
      ts: now,
      mode: 'chain',
      op: null,
      a: null,
      b: null,
      expression: q.text,
      numbersCount: q.nums.length,
      correctAnswer: q.answer,
      givenAnswer: input.given,
      correct: input.correct,
      skipped: input.skipped,
      ms,
      msCapped: Math.min(ms, 60_000),
      atPace,
      paceAtTime: null,
      fastLimitAtTime: null,
      level: null,
      device,
    };
  }

  const updated = recordInSession(session, {
    type: q.kind === 'tables' ? q.op : 'chain',
    correct: input.correct,
    ms,
    atPace,
    now,
    level: levelNote,
  });
  patch.openSessionId = updated.id;
  setState({ ...patch, eventsVersion: st.eventsVersion + 1 });
  putSession(updated);

  const stored: StoredEvent = { ...event, _synced: 0 };
  outbox.set(stored.id, stored);
  void localDb().putEvent(stored);
  if (patch.mastery) saveDoc('mastery');
  if (patch.pace) saveDoc('pace');
  if (patch.settings) saveDoc('settings');
  requestSync();
  return { atPace, limit, chainLevelUp };
}

// ---------------------------------------------------------------- sessions

/** Close the open session. Returns its totals (or null if none was open). */
export function closeOpenSession(): { n: number; avg: number | null } | null {
  const s = openSession(state);
  if (!s) return null;
  const closed = closeSessionPure(s);
  setState({ openSessionId: null, chainRun: 0 });
  putSession(closed);
  requestSync(true);
  const t = sessionTotals(closed);
  return { n: t.n, avg: t.avg };
}

// ---------------------------------------------------------------- settings & levels

const QUESTION_KEYS: (keyof Settings)[] = ['mode', 'op', 'max', 'prog', 'tsel', 'weakOnly', 'chainOps', 'chainCount', 'chainMax', 'chainNoNeg'];

export function updateSettings(patch: Partial<Settings>) {
  const before = state.settings;
  const settings = { ...before, ...patch };
  const resetRecent = patch.op !== undefined || patch.prog !== undefined || patch.mode !== undefined;
  setState({
    settings,
    settingsUpdatedAt: Date.now(),
    ...(resetRecent ? { recent: [] } : {}),
    ...(patch.chainCount !== undefined ? { chainRun: 0 } : {}),
  });
  if (patch.theme) applyTheme(patch.theme);
  saveDoc('settings');
  requestSync();
  if (QUESTION_KEYS.some((k) => k in patch && patch[k] !== before[k])) nextQuestion();
}

export function setLevel(idx: number) {
  const op = state.settings.op;
  const declined = { ...state.declined };
  delete declined[op];
  setState({
    levels: { ...state.levels, [op]: { idx: clampLevel(idx, state.settings.max), updatedAt: Date.now() } },
    declined,
    recent: [],
  });
  saveDoc('levels');
  requestSync();
  nextQuestion();
}

export function declineLevelUp() {
  setState((st) => ({ declined: { ...st.declined, [st.settings.op]: st.answeredCount } }));
}

/** "Clear progress" for one table type: tombstones so the clear syncs to other devices. */
export function clearProgress(op: Op) {
  const now = Date.now();
  const mastery = { ...state.mastery };
  for (const k of Object.keys(mastery))
    if (k.startsWith(op + '|')) mastery[k] = { seen: 0, streak: 0, last: 0, updatedAt: now, deleted: true };
  setState({ mastery, pace: { ...state.pace, [op]: { times: [], updatedAt: now } }, recent: [] });
  saveDoc('mastery');
  saveDoc('pace');
  requestSync();
  nextQuestion();
}

// ---------------------------------------------------------------- import / remote / reset

export async function importFromPrototype(text: string) {
  const data = parsePrototypeExport(text);
  const res = importPrototypePure(data, docs(), new Set(state.sessions.map((s) => s.id)), Date.now());
  const st = res.state.settings.settings!;
  setState({
    mastery: res.state.mastery,
    pace: res.state.pace,
    levels: res.state.levels,
    settings: { ...state.settings, prog: st.prog, tsel: st.tsel },
    settingsUpdatedAt: st.updatedAt,
  });
  for (const s of res.sessions) putSession(s);
  flushDocs();
  requestSync();
  nextQuestion();
  return res.counts;
}

/** Merge a sync response into local state. */
export async function applyRemote(res: SyncResponse) {
  const db = localDb();
  if (res.events.length) {
    await db.putEvents(res.events.map((e) => ({ ...e, _synced: 1 as const })));
    res.events.forEach((e) => outbox.delete(e.id));
  }
  if (res.sessions.length) {
    const byId = new Map(state.sessions.map((s) => [s.id, s]));
    const changed: Session[] = [];
    for (const remote of res.sessions) {
      const local = byId.get(remote.id);
      const merged = mergeSession(local, remote);
      if (merged !== local) {
        byId.set(remote.id, merged);
        changed.push(merged);
      }
    }
    if (changed.length) {
      await db.putSessions(changed);
      setState({ sessions: [...byId.values()].sort((a, b) => a.start - b.start) });
      // a session this device has open but another device closed: drop it as current
      const open = openSession(state);
      if (open?.closed) setState({ openSessionId: null });
    }
  }
  const merged = mergeState(docs(), res.state);
  if (merged.changed.length) {
    const patch: Partial<AppState> = {};
    if (merged.changed.includes('mastery')) patch.mastery = merged.state.mastery!;
    if (merged.changed.includes('pace')) patch.pace = merged.state.pace!;
    if (merged.changed.includes('levels')) patch.levels = merged.state.levels!;
    if (merged.changed.includes('settings') && merged.state.settings?.settings) {
      const s = merged.state.settings.settings;
      patch.settings = { ...DEFAULT_SETTINGS, ...stripStamp(s) };
      patch.settingsUpdatedAt = s.updatedAt;
      applyTheme(patch.settings.theme);
    }
    setState(patch);
    merged.changed.forEach((n) => saveDoc(n));
  }
  if (res.events.length || res.sessions.length) setState((st) => ({ eventsVersion: st.eventsVersion + 1 }));
}

/** Wipe this device's data (after logout / account deletion). */
export async function resetLocal() {
  await localDb().clearAll();
  outbox.clear();
  meta = { ...EMPTY_META };
  const theme = state.settings.theme;
  state = { ...initial(), ready: true, settings: { ...DEFAULT_SETTINGS, theme } };
  listeners.forEach((l) => l());
  nextQuestion();
}

// ---------------------------------------------------------------- sync hook (set by sync.ts)

let syncRequester: (urgent?: boolean) => void = () => {};
export function setSyncRequester(fn: (urgent?: boolean) => void) {
  syncRequester = fn;
}
export function requestSync(urgent = false) {
  syncRequester(urgent);
}
