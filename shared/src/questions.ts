import { factAnswer, factKey, fmtNum } from './format';
import { levelList, clampLevel } from './levels';
import { factWeight, pickWeighted } from './weights';
import type { MasteryDoc, Op } from './types';

export interface TableQuestion {
  kind: 'tables';
  op: Op;
  a: number;
  b: number;
  key: string;
  text: string;
  answer: number;
}
export interface ChainQuestion {
  kind: 'chain';
  text: string;
  answer: number;
  nums: number[];
  ops: Op[];
}
export type Question = TableQuestion | ChainQuestion;

export function tableQuestionText(op: Op, a: number, b: number, swap: boolean): string {
  if (op === '+') return swap ? `${b} + ${fmtNum(a, true)}` : `${fmtNum(a)} + ${b}`;
  if (op === '×') return swap ? `${b} × ${fmtNum(a, true)}` : `${fmtNum(a)} × ${b}`;
  return `${fmtNum(a + b)} − ${fmtNum(a, true)}`;
}

export function activeTables(opts: {
  prog: 'levels' | 'free';
  levelIdx: number;
  max: number;
  tsel: number[];
}): number[] {
  if (opts.prog === 'levels') return levelList(opts.max)[clampLevel(opts.levelIdx, opts.max)];
  const sel = opts.tsel.filter((n) => n >= 1 && n <= opts.max);
  return sel.length ? sel : [1];
}

export function makeTableQuestion(opts: {
  op: Op;
  tables: number[];
  max: number;
  mastery: MasteryDoc;
  pace: number | null;
  weakOnly: boolean;
  recent: string[];
  rng?: () => number;
}): TableQuestion | null {
  const rng = opts.rng ?? Math.random;
  const pool: { a: number; b: number; key: string; w: number }[] = [];
  for (const a of opts.tables)
    for (let b = 1; b <= opts.max; b++) {
      const key = factKey(opts.op, a, b);
      const m = opts.mastery[key];
      if (opts.weakOnly && m && !m.deleted && m.streak >= 3) continue;
      pool.push({ a, b, key, w: factWeight(m, opts.pace) });
    }
  const f = pickWeighted(pool, opts.recent, rng);
  if (!f) return null;
  return {
    kind: 'tables',
    op: opts.op,
    a: f.a,
    b: f.b,
    key: f.key,
    text: tableQuestionText(opts.op, f.a, f.b, rng() < 0.5),
    answer: factAnswer(opts.op, f.a, f.b),
  };
}

// ---------- chains ----------

/** Normal order of operations: × first, then + and − left to right. */
export function evalChain(nums: number[], ops: Op[]): number {
  const n = [nums[0]];
  const o: Op[] = [];
  for (let i = 0; i < ops.length; i++) {
    if (ops[i] === '×') n[n.length - 1] *= nums[i + 1];
    else {
      o.push(ops[i]);
      n.push(nums[i + 1]);
    }
  }
  let r = n[0];
  for (let i = 0; i < o.length; i++) r = o[i] === '+' ? r + n[i + 1] : r - n[i + 1];
  return r;
}

export function chainText(nums: number[], ops: Op[]): string {
  let text = String(nums[0]);
  for (let i = 0; i < ops.length; i++) text += ` ${ops[i]} ${nums[i + 1]}`;
  return text;
}

export function makeChainQuestion(opts: {
  ops: Op[];
  count: number;
  max: number;
  noNeg: boolean;
  rng?: () => number;
}): ChainQuestion {
  const rng = opts.rng ?? Math.random;
  const rnd = (a: number, b: number) => a + Math.floor(rng() * (b - a + 1));
  const allowed = opts.ops.length ? opts.ops : (['+'] as Op[]);
  const count = Math.max(2, Math.min(6, opts.count));
  for (let tries = 0; tries < 200; tries++) {
    const ops: Op[] = [];
    for (let i = 0; i < count - 1; i++) ops.push(allowed[Math.floor(rng() * allowed.length)]);
    const nums: number[] = [];
    for (let i = 0; i < count; i++) {
      const touchesMul = (i > 0 && ops[i - 1] === '×') || (i < ops.length && ops[i] === '×');
      nums.push(rnd(touchesMul ? 2 : 1, touchesMul ? Math.min(12, opts.max) : opts.max));
    }
    const answer = evalChain(nums, ops);
    if (opts.noNeg) {
      if (answer < 0) continue;
      if (!ops.includes('×')) {
        let r = nums[0];
        let ok = true;
        for (let i = 0; i < ops.length; i++) {
          r = ops[i] === '+' ? r + nums[i + 1] : r - nums[i + 1];
          if (r < 0) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
      }
    }
    return { kind: 'chain', text: chainText(nums, ops), answer, nums, ops };
  }
  return { kind: 'chain', text: '1 + 1', answer: 2, nums: [1, 1], ops: ['+'] };
}

/** Chain auto level-up: 10 correct in a row adds a number (max 6); a wrong answer resets the run. */
export const CHAIN_RUN_TO_LEVEL = 10;
export function chainProgress(
  run: number,
  count: number,
  correct: boolean,
): { run: number; count: number; leveledUp: boolean } {
  if (!correct) return { run: 0, count, leveledUp: false };
  const r = run + 1;
  if (r >= CHAIN_RUN_TO_LEVEL && count < 6) return { run: 0, count: count + 1, leveledUp: true };
  return { run: r, count, leveledUp: false };
}

/** Classify the operation mix of a chain expression, e.g. "+ −" or "× +". */
export function chainOpMix(expression: string): string {
  const found = new Set<string>();
  for (const ch of expression) if (ch === '+' || ch === '−' || ch === '×') found.add(ch);
  return ['+', '−', '×'].filter((o) => found.has(o)).join(' ') || '?';
}
