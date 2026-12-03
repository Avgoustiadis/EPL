import { factKey, factText, parseFactKey } from './format';
import { levelList } from './levels';
import { median, pace as paceOf, PACE_MIN_SAMPLES, PACE_WINDOW, SESSION_CAP_MS } from './pace';
import { chainOpMix } from './questions';
import { sessionTotals } from './sessions';
import type { AnswerEvent, LevelsDoc, MasteryDoc, Op, PaceDoc, Session, TypeKey } from './types';
import { OPS } from './types';

/**
 * All dashboard statistics, computed from the answer-event log + session aggregates + state.
 * The same function runs for guests (local data) and signed-in users (synced data).
 */

export type StatsType = TypeKey | 'all';
export type RangeKey = '7d' | '30d' | '90d' | 'all';
export const RANGE_DAYS: Record<RangeKey, number | null> = { '7d': 7, '30d': 30, '90d': 90, all: null };
const DAY = 86_400_000;

export interface StatsInput {
  events: AnswerEvent[];
  sessions: Session[];
  mastery: MasteryDoc;
  pace: PaceDoc;
  levels: LevelsDoc;
  max: number;
  type: StatsType;
  range: RangeKey;
  now: number;
  currentSessionId?: string | null;
}

export function dayKey(ts: number): string {
  const d = new Date(ts);
  const m = d.getMonth() + 1;
  const day = d.getDate();
  return `${d.getFullYear()}-${m < 10 ? '0' : ''}${m}-${day < 10 ? '0' : ''}${day}`;
}
export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
function addDays(ts: number, n: number): number {
  const d = new Date(ts);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

export function eventMatches(e: AnswerEvent, type: StatsType): boolean {
  if (type === 'all') return true;
  if (type === 'chain') return e.mode === 'chain';
  return e.mode === 'tables' && e.op === type;
}
export function sessionMatches(s: Session, type: StatsType): boolean {
  if (type === 'all') return Object.values(s.stats).some((st) => st && st.n > 0);
  return (s.stats[type]?.n ?? 0) > 0;
}

export function rangeStart(range: RangeKey, now: number): number {
  const days = RANGE_DAYS[range];
  return days == null ? -Infinity : startOfDay(addDays(now, -(days - 1)));
}

/** Pace at time T = median of the last 40 correct (capped) times answered up to T. */
export function paceAt(sortedCorrectEvents: AnswerEvent[], T: number): number | null {
  // binary search for last index with ts <= T
  let lo = 0,
    hi = sortedCorrectEvents.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedCorrectEvents[mid].ts <= T) lo = mid + 1;
    else hi = mid;
  }
  if (lo < PACE_MIN_SAMPLES) return null;
  return median(sortedCorrectEvents.slice(Math.max(0, lo - PACE_WINDOW), lo).map((e) => e.msCapped));
}

function avg(xs: number[]): number | null {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
}

export interface FactStat {
  key: string;
  op: Op;
  a: number;
  b: number;
  text: string;
  n: number;
  correct: number;
  wrong: number;
  avgMs: number | null;
  acc: number | null;
  times: number[];
  wrongGiven: string[];
}

export function computeFactStats(events: AnswerEvent[]): Map<string, FactStat> {
  const out = new Map<string, FactStat>();
  for (const e of events) {
    if (e.mode !== 'tables' || !e.op || e.a == null || e.b == null) continue;
    const key = factKey(e.op, e.a, e.b);
    let f = out.get(key);
    if (!f) {
      f = {
        key,
        op: e.op,
        a: e.a,
        b: e.b,
        text: factText(e.op, e.a, e.b),
        n: 0,
        correct: 0,
        wrong: 0,
        avgMs: null,
        acc: null,
        times: [],
        wrongGiven: [],
      };
      out.set(key, f);
    }
    f.n++;
    if (e.correct) {
      f.correct++;
      f.times.push(e.msCapped);
    } else {
      f.wrong++;
      if (!e.skipped && e.givenAnswer != null) f.wrongGiven.push(e.givenAnswer);
    }
  }
  for (const f of out.values()) {
    f.avgMs = avg(f.times);
    f.acc = f.n ? f.correct / f.n : null;
  }
  return out;
}

export interface SessionRow {
  id: string;
  start: number;
  end: number;
  durationMs: number;
  n: number;
  c: number;
  acc: number | null;
  avgMs: number | null;
  medianMs: number | null;
  fastRate: number | null;
  levels: Session['levels'];
  current: boolean;
  imported: boolean;
  /** avg time change vs the previous session (negative = faster) */
  delta: number | null;
}

export interface Stats {
  headline: {
    paceNow: number | null;
    pace7: number | null;
    pace30: number | null;
    change7: number | null;
    change30: number | null;
    practiceMs: number;
    answers: number;
    correct: number;
    accuracy: number | null;
    atPaceRate: number | null;
    dayStreak: number;
    longestDayStreak: number;
    daysPractised: number;
    mastered: { op: Op; mastered: number; total: number; level: number; levels: number }[];
    bests: {
      fastestSessionAvg: { ms: number; sessionId: string; start: number } | null;
      longestStreak: number;
      mostAnswers: { n: number; sessionId: string; start: number } | null;
    };
  };
  sessions: SessionRow[];
  daily: { day: string; ts: number; answers: number; correct: number; acc: number | null; avgMs: number | null; paceMs: number | null }[];
  calendar: { day: string; ts: number; answers: number }[];
  levelTimeline: { op: Op; level: number; ts: number }[];
  masteryOverTime: { day: string; ts: number; '+': number; '−': number; '×': number }[];
  perTable: { table: number; label: string; avgMs: number | null; acc: number | null; n: number }[];
  facts: FactStat[];
  slowest: FactStat[];
  mostMissed: FactStat[];
  mostImproved: { fact: FactStat; before: number; after: number; drop: number }[];
  mistakes: { question: string; correctAnswer: number; given: string; count: number }[];
  byHour: { hour: number; n: number; acc: number | null; avgMs: number | null }[];
  histogram: { from: number; to: number; label: string; count: number }[];
  chainsByCount: { count: number; n: number; acc: number | null; avgMs: number | null }[];
  chainsByMix: { mix: string; n: number; acc: number | null; avgMs: number | null }[];
  hasData: boolean;
}

export function computeStats(input: StatsInput): Stats {
  const { type, now, max } = input;
  const from = rangeStart(input.range, now);

  const typeEvents = input.events.filter((e) => eventMatches(e, type)).sort((a, b) => a.ts - b.ts);
  const rangeEvents = typeEvents.filter((e) => e.ts >= from);
  const correctSorted = typeEvents.filter((e) => e.correct);
  const typeSessions = input.sessions.filter((s) => sessionMatches(s, type)).sort((a, b) => a.start - b.start);
  const rangeSessions = typeSessions.filter((s) => s.lastAnswerAt >= from);
  const importedRange = rangeSessions.filter((s) => s.imported);

  // ---- pace ----
  let paceNow = paceAt(correctSorted, now);
  if (paceNow == null && type !== 'all' && type !== 'chain') paceNow = paceOf(input.pace, type);
  const pace7 = paceAt(correctSorted, now - 7 * DAY);
  const pace30 = paceAt(correctSorted, now - 30 * DAY);
  const change = (past: number | null) => (paceNow && past ? (paceNow - past) / past : null);

  // ---- totals (sessions cover imported data too) ----
  let answers = 0,
    correct = 0,
    fast = 0;
  for (const s of rangeSessions) {
    const t = sessionTotals(s, type);
    answers += t.n;
    correct += t.c;
    fast += t.fast;
  }
  let practiceMs = rangeEvents.reduce((s, e) => s + Math.min(e.ms, SESSION_CAP_MS), 0);
  for (const s of importedRange) practiceMs += sessionTotals(s, type).t;

  // ---- day streaks ----
  const days = new Set<string>();
  for (const s of typeSessions) {
    days.add(dayKey(s.start));
    days.add(dayKey(s.lastAnswerAt));
  }
  for (const e of typeEvents) days.add(dayKey(e.ts));
  let dayStreak = 0;
  {
    let d = startOfDay(now);
    if (!days.has(dayKey(d))) d = addDays(d, -1);
    while (days.has(dayKey(d))) {
      dayStreak++;
      d = addDays(d, -1);
    }
  }
  let longestDayStreak = 0;
  {
    const sorted = [...days].sort();
    let run = 0;
    let prev: number | null = null;
    for (const k of sorted) {
      const [y, m, dd] = k.split('-').map(Number);
      const t = new Date(y, m - 1, dd).getTime();
      run = prev != null && dayKey(addDays(prev, 1)) === k ? run + 1 : 1;
      longestDayStreak = Math.max(longestDayStreak, run);
      prev = t;
    }
  }

  // ---- mastery per op ----
  const mastered = OPS.map((op) => {
    let m = 0;
    for (let a = 1; a <= max; a++)
      for (let b = 1; b <= max; b++) {
        const e = input.mastery[factKey(op, a, b)];
        if (e && !e.deleted && e.streak >= 3) m++;
      }
    const levels = levelList(max).length;
    return { op, mastered: m, total: max * max, level: Math.min(levels, (input.levels[op]?.idx ?? 0) + 1), levels };
  });

  // ---- personal bests (all time, this type) ----
  let fastestSessionAvg: Stats['headline']['bests']['fastestSessionAvg'] = null;
  let mostAnswers: Stats['headline']['bests']['mostAnswers'] = null;
  let longestStreak = 0;
  for (const s of typeSessions) {
    const t = sessionTotals(s, type);
    if (t.c >= 10 && t.avg != null && (!fastestSessionAvg || t.avg < fastestSessionAvg.ms))
      fastestSessionAvg = { ms: t.avg, sessionId: s.id, start: s.start };
    if (!mostAnswers || t.n > mostAnswers.n) mostAnswers = { n: t.n, sessionId: s.id, start: s.start };
    if (type === 'all') longestStreak = Math.max(longestStreak, s.best);
  }
  if (type !== 'all') {
    // streak within one type: consecutive correct answers of that type within a session
    let run = 0;
    let sid = '';
    for (const e of typeEvents) {
      if (e.sessionId !== sid) {
        sid = e.sessionId;
        run = 0;
      }
      run = e.correct ? run + 1 : 0;
      longestStreak = Math.max(longestStreak, run);
    }
    for (const s of typeSessions) if (s.imported && Object.keys(s.stats).length === 1) longestStreak = Math.max(longestStreak, s.best);
  }

  // ---- sessions list ----
  const eventsBySession = new Map<string, AnswerEvent[]>();
  for (const e of typeEvents) {
    let l = eventsBySession.get(e.sessionId);
    if (!l) eventsBySession.set(e.sessionId, (l = []));
    l.push(e);
  }
  const sessionRows: SessionRow[] = [];
  let prevAvg: number | null = null;
  for (const s of typeSessions) {
    const t = sessionTotals(s, type);
    const evs = eventsBySession.get(s.id) ?? [];
    const end = s.end ?? s.lastAnswerAt;
    const row: SessionRow = {
      id: s.id,
      start: s.start,
      end,
      durationMs: Math.max(0, end - s.start),
      n: t.n,
      c: t.c,
      acc: t.acc,
      avgMs: t.avg,
      medianMs: median(evs.filter((e) => e.correct).map((e) => Math.min(e.ms, SESSION_CAP_MS))),
      fastRate: t.c ? t.fast / t.c : null,
      levels: s.levels,
      current: s.id === input.currentSessionId,
      imported: !!s.imported,
      delta: prevAvg != null && t.avg != null ? (t.avg - prevAvg) / prevAvg : null,
    };
    if (t.avg != null) prevAvg = t.avg;
    if (s.lastAnswerAt >= from) sessionRows.push(row);
  }
  sessionRows.reverse();

  // ---- daily series (with rolling pace) ----
  const dailyMap = new Map<string, { ts: number; answers: number; correct: number; times: number[] }>();
  const touchDay = (ts: number) => {
    const k = dayKey(ts);
    let d = dailyMap.get(k);
    if (!d) dailyMap.set(k, (d = { ts: startOfDay(ts), answers: 0, correct: 0, times: [] }));
    return d;
  };
  for (const e of rangeEvents) {
    const d = touchDay(e.ts);
    d.answers++;
    if (e.correct) {
      d.correct++;
      d.times.push(Math.min(e.ms, SESSION_CAP_MS));
    }
  }
  for (const s of importedRange) {
    const t = sessionTotals(s, type);
    const d = touchDay(s.start);
    d.answers += t.n;
    d.correct += t.c;
    if (t.c) d.times.push(...Array(t.c).fill(t.t / t.c));
  }
  const daily = [...dailyMap.entries()]
    .sort((a, b) => a[1].ts - b[1].ts)
    .map(([day, d]) => ({
      day,
      ts: d.ts,
      answers: d.answers,
      correct: d.correct,
      acc: d.answers ? d.correct / d.answers : null,
      avgMs: avg(d.times),
      paceMs: paceAt(correctSorted, d.ts + DAY - 1),
    }));

  // ---- calendar: last 53 weeks ----
  const calMap = new Map<string, number>();
  for (const e of typeEvents) calMap.set(dayKey(e.ts), (calMap.get(dayKey(e.ts)) ?? 0) + 1);
  for (const s of typeSessions)
    if (s.imported) calMap.set(dayKey(s.start), (calMap.get(dayKey(s.start)) ?? 0) + sessionTotals(s, type).n);
  const calendar: Stats['calendar'] = [];
  {
    const today = startOfDay(now);
    const startD = new Date(addDays(today, -364));
    startD.setDate(startD.getDate() - startD.getDay()); // align to Sunday
    for (let t = startD.getTime(); t <= today; t = addDays(t, 1))
      calendar.push({ day: dayKey(t), ts: t, answers: calMap.get(dayKey(t)) ?? 0 });
  }

  // ---- level timeline (all time, ops in filter) ----
  const opsInFilter: Op[] = type === 'all' ? OPS : type === 'chain' ? [] : [type];
  const firstLevel = new Map<string, number>();
  const noteLevel = (op: Op, level: number, ts: number) => {
    const k = `${op}|${level}`;
    const cur = firstLevel.get(k);
    if (cur == null || ts < cur) firstLevel.set(k, ts);
  };
  for (const e of input.events)
    if (e.mode === 'tables' && e.op && e.level != null && opsInFilter.includes(e.op)) noteLevel(e.op, e.level, e.ts);
  for (const s of input.sessions)
    for (const op of opsInFilter) {
      const l = s.levels[op];
      if (l != null) noteLevel(op, l, s.start);
    }
  const levelTimeline = [...firstLevel.entries()]
    .map(([k, ts]) => {
      const [op, level] = k.split('|');
      return { op: op as Op, level: Number(level), ts };
    })
    .sort((a, b) => a.ts - b.ts);

  // ---- mastery over time: replay at-pace streaks per fact ----
  const masteryOverTime: Stats['masteryOverTime'] = [];
  {
    const tableEvents = input.events
      .filter((e) => e.mode === 'tables' && e.op && e.a != null && e.b != null)
      .sort((a, b) => a.ts - b.ts);
    if (tableEvents.length) {
      const streak = new Map<string, number>();
      const count: Record<Op, number> = { '+': 0, '−': 0, '×': 0 };
      let i = 0;
      const firstDay = Math.max(startOfDay(tableEvents[0].ts), from === -Infinity ? 0 : from);
      for (let d = startOfDay(tableEvents[0].ts); d <= startOfDay(now); d = addDays(d, 1)) {
        const endOfDay = addDays(d, 1);
        let any = false;
        while (i < tableEvents.length && tableEvents[i].ts < endOfDay) {
          const e = tableEvents[i++];
          any = true;
          const k = factKey(e.op!, e.a!, e.b!);
          const before = streak.get(k) ?? 0;
          const after = e.correct && e.atPace ? before + 1 : 0;
          streak.set(k, after);
          if (before < 3 && after >= 3) count[e.op!]++;
          if (before >= 3 && after < 3) count[e.op!]--;
        }
        if (d >= firstDay && (any || d === startOfDay(now)))
          masteryOverTime.push({ day: dayKey(d), ts: d, '+': count['+'], '−': count['−'], '×': count['×'] });
      }
    }
  }

  // ---- per fact / per table ----
  const factMap = computeFactStats(rangeEvents);
  const facts = [...factMap.values()];
  const tableAgg = new Map<number, { times: number[]; n: number; c: number }>();
  for (const f of facts) {
    let t = tableAgg.get(f.a);
    if (!t) tableAgg.set(f.a, (t = { times: [], n: 0, c: 0 }));
    t.times.push(...f.times);
    t.n += f.n;
    t.c += f.correct;
  }
  const perTable = [...tableAgg.entries()]
    .sort((x, y) => (x[0] > 0 && y[0] > 0 ? x[0] - y[0] : x[0] > 0 ? -1 : y[0] > 0 ? 1 : y[0] - x[0]))
    .map(([table, t]) => ({
      table,
      label: table < 0 ? `−${-table}` : String(table),
      avgMs: avg(t.times),
      acc: t.n ? t.c / t.n : null,
      n: t.n,
    }));

  const slowest = facts
    .filter((f) => f.correct >= 2 && f.avgMs != null)
    .sort((x, y) => y.avgMs! - x.avgMs!)
    .slice(0, 10);
  const mostMissed = facts
    .filter((f) => f.wrong > 0)
    .sort((x, y) => y.wrong - x.wrong || (y.wrong / y.n) - (x.wrong / x.n))
    .slice(0, 10);
  const mostImproved = facts
    .filter((f) => f.times.length >= 4)
    .map((f) => {
      const k = Math.min(3, Math.floor(f.times.length / 2));
      const before = avg(f.times.slice(0, k))!;
      const after = avg(f.times.slice(-k))!;
      return { fact: f, before, after, drop: before - after };
    })
    .filter((x) => x.drop > 0)
    .sort((x, y) => y.drop - x.drop)
    .slice(0, 10);

  // ---- common mistakes ----
  const mistakeMap = new Map<string, { question: string; correctAnswer: number; given: string; count: number }>();
  for (const e of rangeEvents) {
    if (e.correct || e.skipped || e.givenAnswer == null) continue;
    const question =
      e.mode === 'tables' && e.op && e.a != null && e.b != null ? factText(e.op, e.a, e.b) : e.expression ?? '?';
    const given = e.givenAnswer.replace(/^-/, '−');
    const k = `${question}|${given}`;
    const m = mistakeMap.get(k);
    if (m) m.count++;
    else mistakeMap.set(k, { question, correctAnswer: e.correctAnswer, given, count: 1 });
  }
  const mistakes = [...mistakeMap.values()].sort((a, b) => b.count - a.count).slice(0, 15);

  // ---- time of day ----
  const hours = Array.from({ length: 24 }, () => ({ n: 0, c: 0, times: [] as number[] }));
  for (const e of rangeEvents) {
    const h = hours[new Date(e.ts).getHours()];
    h.n++;
    if (e.correct) {
      h.c++;
      h.times.push(Math.min(e.ms, SESSION_CAP_MS));
    }
  }
  const byHour = hours.map((h, hour) => ({ hour, n: h.n, acc: h.n ? h.c / h.n : null, avgMs: avg(h.times) }));

  // ---- speed histogram ----
  const correctTimes = rangeEvents.filter((e) => e.correct).map((e) => e.msCapped);
  const histogram: Stats['histogram'] = [];
  if (correctTimes.length) {
    const sorted = correctTimes.slice().sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? sorted[sorted.length - 1];
    const width = [250, 500, 1000, 2000, 5000].find((w) => p95 / w <= 16) ?? 10000;
    const bins = Math.max(4, Math.ceil(p95 / width));
    for (let i = 0; i < bins; i++) {
      const lo = i * width;
      const hi = i === bins - 1 ? Infinity : (i + 1) * width;
      histogram.push({
        from: lo,
        to: hi,
        label: hi === Infinity ? `${(lo / 1000).toFixed(width < 1000 ? 2 : 0)}s+` : `${(lo / 1000).toFixed(width < 1000 ? 2 : 0)}s`,
        count: 0,
      });
    }
    for (const t of correctTimes) histogram[Math.min(bins - 1, Math.floor(t / width))].count++;
  }

  // ---- chains ----
  const chainEvents = rangeEvents.filter((e) => e.mode === 'chain');
  const groupChains = (keyOf: (e: AnswerEvent) => string) => {
    const m = new Map<string, { n: number; c: number; times: number[] }>();
    for (const e of chainEvents) {
      const k = keyOf(e);
      let g = m.get(k);
      if (!g) m.set(k, (g = { n: 0, c: 0, times: [] }));
      g.n++;
      if (e.correct) {
        g.c++;
        g.times.push(e.msCapped);
      }
    }
    return m;
  };
  const byCount = groupChains((e) => String(e.numbersCount ?? 0));
  const chainsByCount = [2, 3, 4, 5, 6].map((count) => {
    const g = byCount.get(String(count));
    return { count, n: g?.n ?? 0, acc: g && g.n ? g.c / g.n : null, avgMs: g ? avg(g.times) : null };
  });
  const byMix = groupChains((e) => chainOpMix(e.expression ?? ''));
  const chainsByMix = [...byMix.entries()]
    .map(([mix, g]) => ({ mix, n: g.n, acc: g.n ? g.c / g.n : null, avgMs: avg(g.times) }))
    .sort((a, b) => b.n - a.n);

  return {
    headline: {
      paceNow,
      pace7,
      pace30,
      change7: change(pace7),
      change30: change(pace30),
      practiceMs,
      answers,
      correct,
      accuracy: answers ? correct / answers : null,
      atPaceRate: correct ? fast / correct : null,
      dayStreak,
      longestDayStreak,
      daysPractised: days.size,
      mastered,
      bests: { fastestSessionAvg, longestStreak, mostAnswers },
    },
    sessions: sessionRows,
    daily,
    calendar,
    levelTimeline,
    masteryOverTime,
    perTable,
    facts,
    slowest,
    mostMissed,
    mostImproved,
    mistakes,
    byHour,
    histogram,
    chainsByCount,
    chainsByMix,
    hasData: answers > 0 || rangeEvents.length > 0,
  };
}

/** Everything about one fact (for the tap-a-cell detail view). */
export function factHistory(events: AnswerEvent[], key: string) {
  const f = parseFactKey(key);
  if (!f) return null;
  const evs = events
    .filter((e) => e.mode === 'tables' && e.op === f.op && e.a === f.a && e.b === f.b)
    .sort((a, b) => a.ts - b.ts);
  const wrong = new Map<string, number>();
  for (const e of evs)
    if (!e.correct && !e.skipped && e.givenAnswer != null) wrong.set(e.givenAnswer, (wrong.get(e.givenAnswer) ?? 0) + 1);
  return {
    ...f,
    text: factText(f.op, f.a, f.b),
    points: evs.map((e) => ({ ts: e.ts, ms: e.correct ? e.msCapped : null, correct: e.correct, atPace: e.atPace })),
    mistakes: evs.filter((e) => !e.correct).length,
    skipped: evs.filter((e) => e.skipped).length,
    wrongAnswers: [...wrong.entries()].sort((a, b) => b[1] - a[1]).map(([given, count]) => ({ given: given.replace(/^-/, '−'), count })),
  };
}
