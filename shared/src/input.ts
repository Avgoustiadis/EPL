/**
 * Auto-check logic for the answer box (no Enter needed on phones).
 *  - 'correct': typed value equals the answer → accept instantly
 *  - 'prefix':  could still become the answer ("1" when the answer is 12) → wait
 *  - 'wrong':   can no longer become the answer → mark wrong after a short pause
 *  - 'empty':   nothing meaningful typed yet ("" or just "-")
 */
export type InputState = 'empty' | 'prefix' | 'correct' | 'wrong';

export const WRONG_DELAY_MS = 700;
export const NEXT_AFTER_CORRECT_MS = 450;
export const NEXT_AFTER_WRONG_MS = 1600;

export function normaliseInput(raw: string): string {
  return raw.trim().replace(/[−–]/g, '-').replace(/\s+/g, '');
}

export function classifyInput(raw: string, answer: number): InputState {
  const v = normaliseInput(raw);
  if (v === '' || v === '-') return 'empty';
  const target = String(answer);
  if (v === target) return 'correct';
  if (target.startsWith(v)) return 'prefix';
  return 'wrong';
}

/** Manual submit (Check button / Enter): numeric comparison. */
export function isCorrectSubmission(raw: string, answer: number): boolean | null {
  const v = normaliseInput(raw);
  if (v === '' || v === '-') return null;
  const n = Number(v);
  return Number.isFinite(n) && n === answer;
}

/** ± button: toggle a leading minus. */
export function toggleSign(raw: string): string {
  return raw.startsWith('-') || raw.startsWith('−') ? raw.slice(1) : '-' + raw;
}
