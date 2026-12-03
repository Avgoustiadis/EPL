import type { Op } from './types';

export const MINUS = '−';

/** Format a number with a real minus sign; wrap negatives in parentheses when they're a second operand. */
export function fmtNum(n: number, paren = false): string {
  if (n < 0) return paren ? `(${MINUS}${-n})` : `${MINUS}${-n}`;
  return String(n);
}

export function factKey(op: Op, a: number, b: number): string {
  return `${op}|${a}|${b}`;
}
export function parseFactKey(key: string): { op: Op; a: number; b: number } | null {
  const [op, a, b] = key.split('|');
  if (op !== '+' && op !== '−' && op !== '×') return null;
  return { op, a: Number(a), b: Number(b) };
}

export function factAnswer(op: Op, a: number, b: number): number {
  if (op === '+') return a + b;
  if (op === '×') return a * b;
  return b; // (a+b) − a = b
}

/** Canonical text for a fact (used in lists, grid tooltips). */
export function factText(op: Op, a: number, b: number): string {
  if (op === '−') return `${fmtNum(a + b)} − ${fmtNum(a, true)}`;
  return `${fmtNum(a)} ${op} ${b}`;
}

export function fmtSec(ms: number | null | undefined, digits = 2): string {
  if (ms == null || !isFinite(ms)) return '–';
  return `${(ms / 1000).toFixed(digits)}s`;
}

export function fmtPct(x: number | null | undefined): string {
  if (x == null || !isFinite(x)) return '–';
  return `${Math.round(x * 100)}%`;
}

export function fmtDuration(ms: number): string {
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  return `${h} h ${mins % 60} min`;
}
