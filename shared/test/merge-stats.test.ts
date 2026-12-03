import { describe, expect, it } from 'vitest';
import {
  computeStats,
  importPrototype,
  mergeDoc,
  mergeEvents,
  mergeSession,
  mergeState,
  entriesSince,
  parsePrototypeExport,
  DEFAULT_SETTINGS,
  type AnswerEvent,
  type Session,
  type StateDocs,
} from '../src';

const sess = (over: Partial<Session>): Session => ({
  id: 's1',
  start: 0,
  end: null,
  lastAnswerAt: 0,
  closed: false,
  stats: {},
  streak: 0,
  best: 0,
  levels: {},
  ...over,
});

describe('state merge (per-entry last writer wins)', () => {
  it('newest updatedAt wins per entry', () => {
    const a = { x: { v: 1, updatedAt: 10 }, y: { v: 1, updatedAt: 30 } };
    const b = { x: { v: 2, updatedAt: 20 }, y: { v: 2, updatedAt: 25 }, z: { v: 2, updatedAt: 1 } };
    const r = mergeDoc(a, b);
    expect(r.doc).toEqual({ x: { v: 2, updatedAt: 20 }, y: { v: 1, updatedAt: 30 }, z: { v: 2, updatedAt: 1 } });
    expect(r.changed).toBe(true);
    expect(mergeDoc(r.doc, a).changed).toBe(false);
  });
  it('ties keep the existing value', () => {
    expect(mergeDoc({ x: { v: 1, updatedAt: 5 } }, { x: { v: 2, updatedAt: 5 } }).doc.x).toEqual({ v: 1, updatedAt: 5 });
  });
  it('tombstones propagate', () => {
    const r = mergeDoc(
      { '+|1|1': { seen: 4, streak: 3, last: 2 as const, updatedAt: 1 } },
      { '+|1|1': { seen: 0, streak: 0, last: 0 as const, updatedAt: 2, deleted: true } },
    );
    expect(r.doc['+|1|1'].deleted).toBe(true);
  });
  it('mergeState reports changed docs', () => {
    const r = mergeState({ levels: { '+': { idx: 1, updatedAt: 1 } } }, { levels: { '+': { idx: 3, updatedAt: 2 } }, pace: {} });
    expect(r.changed).toEqual(['levels']);
    expect(r.state.levels!['+']!.idx).toBe(3);
  });
  it('entriesSince filters', () => {
    expect(Object.keys(entriesSince({ a: { updatedAt: 1 }, b: { updatedAt: 5 } }, 5))).toEqual(['b']);
  });
});

describe('session merge', () => {
  it('newest lastAnswerAt wins', () => {
    const a = sess({ lastAnswerAt: 10, stats: { '+': { n: 1, c: 1, t: 1, fast: 1 } } });
    const b = sess({ lastAnswerAt: 20, stats: { '+': { n: 2, c: 2, t: 2, fast: 2 } } });
    expect(mergeSession(a, b).stats['+']!.n).toBe(2);
    expect(mergeSession(b, a).stats['+']!.n).toBe(2);
  });
  it('closed is sticky', () => {
    const closedOld = sess({ lastAnswerAt: 10, closed: true, end: 10 });
    const openNew = sess({ lastAnswerAt: 20 });
    const m = mergeSession(closedOld, openNew);
    expect(m.closed).toBe(true);
    expect(m.lastAnswerAt).toBe(20);
    expect(m.end).toBe(20);
    expect(mergeSession(openNew, closedOld).closed).toBe(true);
  });
  it('unknown session is taken as is', () => {
    const b = sess({ id: 'new' });
    expect(mergeSession(undefined, b)).toBe(b);
  });
});

describe('events merge', () => {
  it('unions by id (idempotent uploads)', () => {
    const e = (id: string, ts: number) => ({ id, ts }) as AnswerEvent;
    const r = mergeEvents([e('a', 1), e('b', 2)], [e('b', 2), e('c', 0)]);
    expect(r.map((x) => x.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('prototype import', () => {
  const blob = JSON.stringify({
    version: 1,
    exportedAt: '2026-11-01T00:00:00Z',
    mastery: { '×|7|8': { streak: 3, last: 2, seen: 9, t: 1400, errs: 1 }, '+|1|1': { streak: 1, last: 1, seen: 2 } },
    pace: { '×': [1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800] },
    levels: { '×': 4, '+': 99 },
    prog: 'free',
    tsel: [2, 3],
    sessions: [
      { id: 'sabc', start: 1000, last: 61000, closed: true, end: 61000, stats: { '×': { n: 20, c: 18, t: 22000, fast: 15 } }, streak: 3, best: 9, levels: { '×': 5 } },
    ],
  });
  const empty: StateDocs = { mastery: {}, pace: {}, levels: {}, settings: {} };
  it('maps everything into the new model', () => {
    const r = importPrototype(parsePrototypeExport(blob), empty, new Set(), 5);
    expect(r.state.mastery['×|7|8']).toEqual({ seen: 9, streak: 3, last: 2, t: 1400, errs: 1, updatedAt: 5 });
    expect(r.state.pace['×']!.times.length).toBe(9);
    expect(r.state.levels['×']!.idx).toBe(4);
    expect(r.state.levels['+']!.idx).toBe(22); // clamped to the last level for max 12
    expect(r.state.settings.settings).toMatchObject({ prog: 'free', tsel: [2, 3], max: DEFAULT_SETTINGS.max });
    expect(r.sessions[0]).toMatchObject({ id: 'sabc', imported: true, closed: true, lastAnswerAt: 61000, best: 9, levels: { '×': 5 } });
    expect(r.counts).toEqual({ facts: 2, sessions: 1, paceTypes: 1 });
  });
  it('does not overwrite better local data or duplicate sessions', () => {
    const local: StateDocs = {
      ...empty,
      mastery: { '×|7|8': { seen: 50, streak: 6, last: 2, t: 900, updatedAt: 1 } },
      levels: { '×': { idx: 8, updatedAt: 1 } },
    };
    const r = importPrototype(parsePrototypeExport(blob), local, new Set(['sabc']), 5);
    expect(r.state.mastery['×|7|8'].seen).toBe(50);
    expect(r.state.levels['×']!.idx).toBe(8);
    expect(r.sessions).toEqual([]);
  });
  it('rejects junk', () => {
    expect(() => parsePrototypeExport('nope')).toThrow();
    expect(() => parsePrototypeExport('{"version":2}')).toThrow();
  });
});

describe('stats', () => {
  const day = 86_400_000;
  const now = new Date(2026, 11, 3, 12).getTime();
  const ev = (i: number, over: Partial<AnswerEvent> = {}): AnswerEvent => ({
    id: `e${i}`,
    sessionId: 'S',
    ts: now - day + i * 1000,
    mode: 'tables',
    op: '×',
    a: 7,
    b: 8,
    expression: null,
    numbersCount: null,
    correctAnswer: 56,
    givenAnswer: '56',
    correct: true,
    skipped: false,
    ms: 1000,
    msCapped: 1000,
    atPace: true,
    paceAtTime: null,
    fastLimitAtTime: null,
    level: 3,
    device: 'mobile',
    ...over,
  });
  const events = [
    ...Array.from({ length: 10 }, (_, i) => ev(i, { ms: 1000 + i * 100, msCapped: 1000 + i * 100 })),
    ev(20, { correct: false, givenAnswer: '54', atPace: false }),
    ev(21, { correct: false, givenAnswer: '54', atPace: false }),
    ev(22, { correct: false, givenAnswer: null, skipped: true, atPace: false }),
  ];
  const sessions = [
    sess({ id: 'S', start: now - day, lastAnswerAt: now - day + 22000, closed: true, end: now - day + 22000, stats: { '×': { n: 13, c: 10, t: 14500, fast: 8 } }, best: 10 }),
    sess({ id: 'P', start: now - 3 * day, lastAnswerAt: now - 3 * day + 1000, closed: true, end: now - 3 * day + 1000, stats: { '×': { n: 20, c: 20, t: 40000, fast: 10 } }, imported: true, best: 20, levels: { '×': 2 } }),
  ];
  const base = { events, sessions, mastery: {}, pace: {}, levels: {}, max: 12, now };
  it('computes headline numbers', () => {
    const s = computeStats({ ...base, type: '×', range: '30d' });
    expect(s.headline.answers).toBe(33);
    expect(s.headline.correct).toBe(30);
    expect(s.headline.paceNow).toBe(1500);
    expect(s.headline.practiceMs).toBe(events.reduce((x, e) => x + e.ms, 0) + 40000);
    expect(s.headline.dayStreak).toBe(1); // yesterday only (today not practised yet)
    expect(s.headline.bests.mostAnswers!.n).toBe(20);
    expect(s.headline.bests.fastestSessionAvg!.ms).toBe(1450);
  });
  it('lists common mistakes and sessions with deltas', () => {
    const s = computeStats({ ...base, type: '×', range: 'all' });
    expect(s.mistakes[0]).toMatchObject({ question: '7 × 8', given: '54', count: 2 });
    expect(s.sessions.map((r) => r.id)).toEqual(['S', 'P']);
    expect(s.sessions[0].delta).toBeCloseTo((1450 - 2000) / 2000);
    expect(s.levelTimeline).toEqual([
      { op: '×', level: 2, ts: now - 3 * day },
      { op: '×', level: 3, ts: now - day },
    ]);
  });
  it('filters by type', () => {
    const s = computeStats({ ...base, type: '+', range: 'all' });
    expect(s.hasData).toBe(false);
    expect(s.headline.answers).toBe(0);
  });
});
