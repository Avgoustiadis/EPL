import type { AnswerEvent, Session } from './types';

function cell(v: unknown): string {
  if (v == null) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const EVENT_COLUMNS: (keyof AnswerEvent)[] = [
  'id', 'sessionId', 'ts', 'mode', 'op', 'a', 'b', 'expression', 'numbersCount', 'correctAnswer',
  'givenAnswer', 'correct', 'skipped', 'ms', 'msCapped', 'atPace', 'paceAtTime', 'fastLimitAtTime', 'level', 'device',
];

export function eventsToCsv(events: AnswerEvent[]): string {
  const head = [...EVENT_COLUMNS, 'isoTime'].join(',');
  const rows = events.map((e) => [...EVENT_COLUMNS.map((c) => cell(e[c])), cell(new Date(e.ts).toISOString())].join(','));
  return [head, ...rows].join('\n');
}

export function sessionsToCsv(sessions: Session[]): string {
  const head = 'id,start,end,lastAnswerAt,closed,imported,type,answers,correct,sumCorrectMs,atPace,best';
  const rows: string[] = [];
  for (const s of sessions)
    for (const [type, st] of Object.entries(s.stats)) {
      if (!st) continue;
      rows.push(
        [s.id, new Date(s.start).toISOString(), s.end ? new Date(s.end).toISOString() : '', new Date(s.lastAnswerAt).toISOString(), s.closed, !!s.imported, type, st.n, st.c, Math.round(st.t), st.fast, s.best]
          .map(cell)
          .join(','),
      );
    }
  return [head, ...rows].join('\n');
}
