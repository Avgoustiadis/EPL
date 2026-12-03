import { describe, expect, it } from 'vitest';
import {
  applyAnswer,
  capTime,
  classifyInput,
  closeSession,
  evalChain,
  factKey,
  factWeight,
  fastLimitFromPace,
  isCorrectSubmission,
  isSnoozed,
  levelList,
  levelStatus,
  makeChainQuestion,
  makeTableQuestion,
  chainProgress,
  paceFromTimes,
  pickWeighted,
  recordInSession,
  sessionForAnswer,
  SESSION_GAP_MS,
  tableQuestionText,
  toggleSign,
  type MasteryDoc,
  type MasteryEntry,
} from '../src';

const seq = (vals: number[]) => {
  let i = 0;
  return () => vals[i++ % vals.length];
};

describe('pace & fast limit', () => {
  it('needs at least 8 answers', () => {
    expect(paceFromTimes([1000, 1000, 1000])).toBeNull();
    expect(paceFromTimes(Array(8).fill(1200))).toBe(1200);
  });
  it('is the median of the last 40', () => {
    const old = Array(40).fill(5000);
    const recent = Array(40).fill(1000);
    expect(paceFromTimes([...old, ...recent])).toBe(1000);
    expect(paceFromTimes([900, 1000, 1100, 1200, 1300, 1400, 1500, 9000, 9000])).toBe(1300);
  });
  it('fast limit = min(3000, pace × 1.2), 3000 without pace', () => {
    expect(fastLimitFromPace(null)).toBe(3000);
    expect(fastLimitFromPace(1200)).toBeCloseTo(1440);
    expect(fastLimitFromPace(4000)).toBe(3000);
  });
  it('caps times at 3 × pace, or 10 s before a pace exists', () => {
    expect(capTime(50_000, null)).toBe(10_000);
    expect(capTime(50_000, 1000)).toBe(3000);
    expect(capTime(800, 1000)).toBe(800);
  });
});

describe('applyAnswer (per-fact memory)', () => {
  it('first correct at pace', () => {
    const r = applyAnswer(undefined, true, 1000, 1200, 1);
    expect(r.atPace).toBe(true);
    expect(r.entry).toMatchObject({ seen: 1, streak: 1, last: 2, t: 1000 });
  });
  it('smooths t 50/50 and treats slower-than-limit as slow', () => {
    const prev: MasteryEntry = { seen: 3, streak: 2, last: 2, t: 1000, updatedAt: 0 };
    const r = applyAnswer(prev, true, 1500, 1200, 1); // limit 1440
    expect(r.atPace).toBe(false);
    expect(r.entry).toMatchObject({ last: 1, streak: 0, t: 1250 });
  });
  it('wrong answer resets streak and bumps errs', () => {
    const r = applyAnswer({ seen: 1, streak: 4, last: 2, t: 900, updatedAt: 0 }, false, 2000, 1200, 1);
    expect(r.entry).toMatchObject({ last: 0, streak: 0, errs: 1, seen: 2, t: 900 });
  });
  it('errs decay by 0.5 on an at-pace answer', () => {
    const r = applyAnswer({ seen: 1, streak: 0, last: 0, errs: 2, updatedAt: 0 }, true, 500, 1200, 1);
    expect(r.entry.errs).toBe(1.5);
  });
  it('uses the capped time for smoothing', () => {
    const r = applyAnswer(undefined, true, 60_000, 1000, 1);
    expect(r.entry.t).toBe(3000);
    expect(r.capped).toBe(3000);
  });
  it('a tombstoned entry starts fresh', () => {
    const r = applyAnswer({ seen: 9, streak: 9, last: 2, updatedAt: 0, deleted: true }, true, 500, null, 5);
    expect(r.entry.seen).toBe(1);
    expect(r.entry.deleted).toBeUndefined();
  });
});

describe('weights', () => {
  it('unseen 4, missed 10', () => {
    expect(factWeight(undefined, 1000)).toBe(4);
    expect(factWeight({ seen: 1, streak: 0, last: 0, updatedAt: 0 }, 1000)).toBe(10);
  });
  it('not enough data: 3 slow, 0.4 if streak ≥ 3, else 1.5', () => {
    expect(factWeight({ seen: 1, streak: 0, last: 1, t: 1000, updatedAt: 0 }, null)).toBe(3);
    expect(factWeight({ seen: 3, streak: 3, last: 2, t: 1000, updatedAt: 0 }, null)).toBe(0.4);
    expect(factWeight({ seen: 1, streak: 1, last: 2, updatedAt: 0 }, 1000)).toBe(1.5);
  });
  it('ratio^6 with modifiers and clamp', () => {
    expect(factWeight({ seen: 2, streak: 1, last: 2, t: 1250, updatedAt: 0 }, 1000)).toBeCloseTo(Math.pow(1.25, 6));
    expect(factWeight({ seen: 2, streak: 0, last: 1, t: 1250, updatedAt: 0 }, 1000)).toBeCloseTo(Math.pow(1.25, 6) * 1.5);
    expect(factWeight({ seen: 9, streak: 5, last: 2, t: 1000, updatedAt: 0 }, 1000)).toBe(0.5);
    expect(factWeight({ seen: 9, streak: 5, last: 2, t: 500, updatedAt: 0 }, 1000)).toBe(0.25);
    expect(factWeight({ seen: 9, streak: 0, last: 1, t: 3000, updatedAt: 0 }, 1000)).toBe(10);
    expect(factWeight({ seen: 2, streak: 1, last: 2, t: 1000, errs: 5, updatedAt: 0 }, 1000)).toBeCloseTo(1.9);
  });
  it('a fact 25% slower than the norm comes up far more often than uniform', () => {
    const mastery: MasteryDoc = {};
    for (let a = 1; a <= 12; a++)
      for (let b = 1; b <= 12; b++) mastery[factKey('+', a, b)] = { seen: 10, streak: 5, last: 2, t: 1200, updatedAt: 0 };
    mastery[factKey('+', 7, 8)] = { seen: 10, streak: 0, last: 1, t: 1500, updatedAt: 0 };
    let hits = 0;
    const N = 20000;
    let recent: string[] = [];
    for (let i = 0; i < N; i++) {
      const q = makeTableQuestion({ op: '+', tables: levelList(12)[10], max: 12, mastery, pace: 1200, weakOnly: false, recent })!;
      if (q.key === '+|7|8') hits++;
      recent = [...recent, q.key].slice(-10);
    }
    const ratioVsUniform = hits / N / (1 / 144);
    expect(ratioVsUniform).toBeGreaterThan(4);
  });
  it('never repeats the last 3 facts when the pool allows', () => {
    const pool = ['a', 'b', 'c', 'd', 'e'].map((key) => ({ key, w: 1 }));
    for (let i = 0; i < 200; i++) {
      const p = pickWeighted(pool, ['a', 'b', 'c'])!;
      expect(['d', 'e']).toContain(p.key);
    }
    // pool of 2: only the last one is banned
    const small = [{ key: 'x', w: 1 }, { key: 'y', w: 100 }];
    expect(pickWeighted(small, ['y'])!.key).toBe('x');
    // pool of 1: allowed to repeat
    expect(pickWeighted([{ key: 'z', w: 1 }], ['z'])!.key).toBe('z');
  });
});

describe('question formats', () => {
  it('formats negatives with a real minus and parentheses as second operand', () => {
    expect(tableQuestionText('+', -3, 7, false)).toBe('−3 + 7');
    expect(tableQuestionText('+', -3, 7, true)).toBe('7 + (−3)');
    expect(tableQuestionText('×', -3, 8, true)).toBe('8 × (−3)');
    expect(tableQuestionText('−', -3, 8, false)).toBe('5 − (−3)');
    expect(tableQuestionText('−', 4, 7, false)).toBe('11 − 4');
  });
  it('weakOnly skips mastered facts', () => {
    const mastery: MasteryDoc = { [factKey('×', 1, 1)]: { seen: 3, streak: 3, last: 2, updatedAt: 0 } };
    for (let i = 0; i < 50; i++) {
      const q = makeTableQuestion({ op: '×', tables: [1], max: 2, mastery, pace: null, weakOnly: true, recent: [] });
      expect(q!.key).toBe('×|1|2');
    }
  });
});

describe('levels', () => {
  it('max 12 → 23 levels', () => {
    const L = levelList(12);
    expect(L.length).toBe(23);
    expect(L[0]).toEqual([1, 2]);
    expect(L[10]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(L[11]).toEqual([-1]);
    expect(L[22]).toEqual([-12]);
  });
  it('pass rule: streak ≥ 2, not missed, t ≤ limit for every fact', () => {
    const mastery: MasteryDoc = {};
    for (const a of [1, 2]) for (let b = 1; b <= 3; b++) mastery[factKey('+', a, b)] = { seen: 2, streak: 2, last: 2, t: 1000, updatedAt: 0 };
    expect(levelStatus([1, 2], '+', 3, mastery, 1000, 1200)).toEqual({ ready: 6, total: 6, passed: true });
    mastery[factKey('+', 2, 3)] = { ...mastery[factKey('+', 2, 3)], t: 1300 };
    expect(levelStatus([1, 2], '+', 3, mastery, 1000, 1200).passed).toBe(false);
    mastery[factKey('+', 2, 3)] = { seen: 3, streak: 1, last: 2, t: 900, updatedAt: 0 };
    expect(levelStatus([1, 2], '+', 3, mastery, 1000, 1200).ready).toBe(5);
    mastery[factKey('+', 2, 3)] = { seen: 3, streak: 5, last: 0, t: 900, updatedAt: 0 };
    expect(levelStatus([1, 2], '+', 3, mastery, 1000, 1200).ready).toBe(5);
  });
  it('snooze lasts 30 answers', () => {
    expect(isSnoozed(undefined, 5)).toBe(false);
    expect(isSnoozed(10, 39)).toBe(true);
    expect(isSnoozed(10, 40)).toBe(false);
  });
});

describe('auto-check input', () => {
  it('classifies typed values', () => {
    expect(classifyInput('', 12)).toBe('empty');
    expect(classifyInput('-', -5)).toBe('empty');
    expect(classifyInput('1', 12)).toBe('prefix');
    expect(classifyInput('12', 12)).toBe('correct');
    expect(classifyInput('13', 12)).toBe('wrong');
    expect(classifyInput('2', 12)).toBe('wrong');
    expect(classifyInput('-5', -5)).toBe('correct');
    expect(classifyInput('−5', -5)).toBe('correct');
    expect(classifyInput('5', -5)).toBe('wrong');
    expect(classifyInput('-', 5)).toBe('empty');
    expect(classifyInput('-1', -12)).toBe('prefix');
    expect(classifyInput('012', 12)).toBe('wrong');
  });
  it('manual submit compares numerically', () => {
    expect(isCorrectSubmission('1', 12)).toBe(false);
    expect(isCorrectSubmission(' 12 ', 12)).toBe(true);
    expect(isCorrectSubmission('', 12)).toBeNull();
  });
  it('± toggles a leading minus', () => {
    expect(toggleSign('5')).toBe('-5');
    expect(toggleSign('-5')).toBe('5');
    expect(toggleSign('')).toBe('-');
  });
});

describe('chains', () => {
  it('× before + and −', () => {
    expect(evalChain([2, 3, 4], ['+', '×'])).toBe(14);
    expect(evalChain([10, 2, 3, 4], ['−', '×', '+'])).toBe(8);
  });
  it('keeps × operands in 2–12 and avoids negatives', () => {
    for (let i = 0; i < 300; i++) {
      const q = makeChainQuestion({ ops: ['+', '−', '×'], count: 4, max: 1000, noNeg: true });
      expect(q.answer).toBeGreaterThanOrEqual(0);
      q.ops.forEach((o, j) => {
        if (o === '×') {
          expect(q.nums[j]).toBeGreaterThanOrEqual(2);
          expect(q.nums[j]).toBeLessThanOrEqual(12);
          expect(q.nums[j + 1]).toBeLessThanOrEqual(12);
        }
      });
    }
  });
  it('running totals stay ≥ 0 without ×', () => {
    for (let i = 0; i < 300; i++) {
      const q = makeChainQuestion({ ops: ['+', '−'], count: 5, max: 20, noNeg: true });
      let r = q.nums[0];
      q.ops.forEach((o, j) => {
        r = o === '+' ? r + q.nums[j + 1] : r - q.nums[j + 1];
        expect(r).toBeGreaterThanOrEqual(0);
      });
    }
  });
  it('10 in a row adds a number; wrong resets', () => {
    let s = { run: 0, count: 2, leveledUp: false };
    for (let i = 0; i < 10; i++) s = chainProgress(s.run, s.count, true);
    expect(s).toEqual({ run: 0, count: 3, leveledUp: true });
    s = chainProgress(5, 3, false);
    expect(s.run).toBe(0);
    expect(chainProgress(9, 6, true)).toEqual({ run: 10, count: 6, leveledUp: false });
  });
  it('deterministic with rng', () => {
    const q = makeChainQuestion({ ops: ['+'], count: 2, max: 9, noNeg: true, rng: seq([0, 0.5, 0.99]) });
    expect(q.text).toBe('5 + 9');
  });
});

describe('sessions', () => {
  let n = 0;
  const id = () => `s${++n}`;
  it('starts with the first answer', () => {
    const r = sessionForAnswer(null, 1000, id);
    expect(r.session.start).toBe(1000);
    expect(r.closed).toBeNull();
  });
  it('continues within 30 minutes', () => {
    const s = sessionForAnswer(null, 0, id).session;
    const r = sessionForAnswer({ ...s, lastAnswerAt: 0 }, SESSION_GAP_MS - 1, id);
    expect(r.session.id).toBe(s.id);
  });
  it('closes a stale session at its last answer time and opens a new one', () => {
    const s = { ...sessionForAnswer(null, 0, id).session, lastAnswerAt: 5000 };
    const r = sessionForAnswer(s, 5000 + SESSION_GAP_MS, id);
    expect(r.closed).toMatchObject({ id: s.id, closed: true, end: 5000 });
    expect(r.session.id).not.toBe(s.id);
  });
  it('a closed session is never reused', () => {
    const s = closeSession(sessionForAnswer(null, 0, id).session);
    expect(sessionForAnswer(s, 10, id).session.id).not.toBe(s.id);
  });
  it('records per-type stats, capped times, streaks and levels', () => {
    let s = sessionForAnswer(null, 0, id).session;
    s = recordInSession(s, { type: '×', correct: true, ms: 1200, atPace: true, now: 1, level: { op: '×', level: 3 } });
    s = recordInSession(s, { type: '×', correct: true, ms: 50_000, atPace: false, now: 2 });
    s = recordInSession(s, { type: '×', correct: false, ms: 900, atPace: false, now: 3 });
    s = recordInSession(s, { type: 'chain', correct: true, ms: 4000, atPace: true, now: 4 });
    expect(s.stats['×']).toEqual({ n: 3, c: 2, t: 11_200, fast: 1 });
    expect(s.stats.chain).toEqual({ n: 1, c: 1, t: 4000, fast: 1 });
    expect(s.best).toBe(2);
    expect(s.streak).toBe(1);
    expect(s.levels['×']).toBe(3);
    expect(s.lastAnswerAt).toBe(4);
  });
});
