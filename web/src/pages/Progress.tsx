import {
  computeStats,
  factHistory,
  factKey,
  factText,
  fmtDuration,
  fmtNum,
  fmtPct,
  fmtSec,
  OPS,
  TYPE_NAMES,
  type FactStat,
  type Op,
  type RangeKey,
  type Stats,
  type StatsType,
} from '@qat/shared';
import { useMemo, useState, type ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { axisProps, CalendarHeatmap, ChartBox, LegendItem, opColorKey, TipBox, useChartColors, type ChartColors } from '../components/charts';
import { Card, Delta, Empty, Segmented } from '../components/ui';
import { useStore } from '../engine/store';
import { useEvents } from '../engine/useEvents';
import { linkProps } from '../lib/router';
import { cx, dateFmt, timeFmt } from '../lib/util';

const TYPES: { value: StatsType; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: '+', label: 'Addition' },
  { value: '−', label: 'Subtraction' },
  { value: '×', label: 'Multiplication' },
  { value: 'chain', label: 'Chains' },
];
const RANGES: { value: RangeKey; label: string }[] = [
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
  { value: '90d', label: '90d' },
  { value: 'all', label: 'All' },
];

const sec = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

function readPref<T extends string>(key: string, fallback: T): T {
  try {
    return (sessionStorage.getItem(key) as T) || fallback;
  } catch {
    return fallback;
  }
}
function writePref(key: string, v: string) {
  try {
    sessionStorage.setItem(key, v);
  } catch {
    /* ignore */
  }
}

export default function Progress() {
  const events = useEvents();
  const sessions = useStore((s) => s.sessions);
  const mastery = useStore((s) => s.mastery);
  const pace = useStore((s) => s.pace);
  const levels = useStore((s) => s.levels);
  const max = useStore((s) => s.settings.max);
  const openId = useStore((s) => s.openSessionId);
  const [type, setTypeRaw] = useState<StatsType>(() => readPref('qat_ptype', 'all'));
  const [range, setRangeRaw] = useState<RangeKey>(() => readPref('qat_prange', '30d'));
  const setType = (v: StatsType) => (writePref('qat_ptype', v), setTypeRaw(v));
  const setRange = (v: RangeKey) => (writePref('qat_prange', v), setRangeRaw(v));

  const stats = useMemo(
    () =>
      events &&
      computeStats({ events, sessions, mastery, pace, levels, max, type, range, now: Date.now(), currentSessionId: openId }),
    [events, sessions, mastery, pace, levels, max, type, range, openId],
  );

  return (
    <div className="space-y-4">
      <div className="sticky top-[49px] z-10 -mx-4 flex flex-wrap items-center gap-2 bg-bg/90 px-4 py-2 backdrop-blur">
        <div className="-mx-1 max-w-full overflow-x-auto px-1">
          <Segmented label="Table type" size="sm" value={type} onChange={setType} options={TYPES} />
        </div>
        <Segmented label="Date range" size="sm" value={range} onChange={setRange} options={RANGES} />
      </div>
      {!stats ? (
        <Empty>Loading your history…</Empty>
      ) : (
        <ProgressBody stats={stats} type={type} range={range} />
      )}
    </div>
  );
}

function ProgressBody({ stats, type, range }: { stats: Stats; type: StatsType; range: RangeKey }) {
  const c = useChartColors();
  const showTables = type !== 'chain';
  const showChains = type === 'chain' || (type === 'all' && stats.chainsByCount.some((x) => x.n > 0));
  return (
    <>
      <Headline stats={stats} type={type} />
      {!stats.hasData && (
        <Card>
          <Empty>
            No answers {range === 'all' ? 'yet' : 'in this range'} for {type === 'all' ? 'any type' : TYPE_NAMES[type]}.{' '}
            <a {...linkProps('/')} className="text-accent underline">
              Start practising
            </a>
            .
          </Empty>
        </Card>
      )}
      {stats.hasData && (
        <>
          <SessionChart stats={stats} c={c} />
          <div className="grid gap-4 md:grid-cols-2">
            <PaceChart stats={stats} c={c} />
            <AccuracyChart stats={stats} c={c} />
          </div>
          <AnswersPerDay stats={stats} c={c} />
        </>
      )}
      <CalendarHeatmap days={stats.calendar} />
      {showTables && (stats.levelTimeline.length > 0 || stats.masteryOverTime.length > 0) && (
        <div className="grid gap-4 md:grid-cols-2">
          <LevelTimeline stats={stats} c={c} type={type} />
          <MasteryOverTime stats={stats} c={c} type={type} />
        </div>
      )}
      {showTables && stats.perTable.length > 0 && <PerTable stats={stats} c={c} />}
      {showTables && stats.facts.length > 0 && <FactHeatmap stats={stats} type={type} />}
      {stats.hasData && <FactLists stats={stats} />}
      {stats.hasData && (
        <div className="grid gap-4 md:grid-cols-2">
          <TimeOfDay stats={stats} c={c} />
          <Histogram stats={stats} c={c} />
        </div>
      )}
      {showChains && <ChainCharts stats={stats} c={c} />}
      <SessionsList stats={stats} />
    </>
  );
}

// ---------------------------------------------------------------- headline

function Tile({ label, value, sub, className }: { label: string; value: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={cx('rounded-2xl border border-line bg-card p-3.5', className)}>
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-0.5 text-2xl leading-tight font-semibold">{value}</div>
      {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
    </div>
  );
}

function Headline({ stats, type }: { stats: Stats; type: StatsType }) {
  const h = stats.headline;
  const ops: Op[] = type === 'all' ? OPS : type === 'chain' ? [] : [type];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Tile
          className="col-span-2 md:col-span-1"
          label={type === 'chain' ? 'Typical time now' : 'Your pace now'}
          value={fmtSec(h.paceNow)}
          sub={
            <span className="flex flex-col gap-0.5">
              <span>
                7 days ago {fmtSec(h.pace7)} <Delta value={h.change7} />
              </span>
              <span>
                30 days ago {fmtSec(h.pace30)} <Delta value={h.change30} />
              </span>
            </span>
          }
        />
        <Tile label="Practice time" value={fmtDuration(h.practiceMs)} sub={`${h.answers.toLocaleString()} answers`} />
        <Tile label="Accuracy" value={fmtPct(h.accuracy)} sub={`${h.correct.toLocaleString()} correct`} />
        <Tile label="At pace" value={fmtPct(h.atPaceRate)} sub="of correct answers" />
        <Tile label="Day streak" value={`${h.dayStreak} ${h.dayStreak === 1 ? 'day' : 'days'}`} sub={`Longest ${h.longestDayStreak} · ${h.daysPractised} ${h.daysPractised === 1 ? 'day' : 'days'} total`} />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {ops.length > 0 && (
          <div className="rounded-2xl border border-line bg-card p-3.5">
            <div className="mb-2 text-xs text-muted">Facts mastered & level</div>
            <ul className="space-y-2">
              {h.mastered
                .filter((m) => ops.includes(m.op))
                .map((m) => (
                  <li key={m.op}>
                    <div className="flex items-baseline justify-between text-sm">
                      <span>{TYPE_NAMES[m.op]}</span>
                      <span className="tnum">
                        <b>{m.mastered}</b> / {m.total} · Level {m.level}/{m.levels}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-card-2">
                      <div className="h-full rounded-full bg-good" style={{ width: `${(100 * m.mastered) / m.total}%` }} />
                    </div>
                  </li>
                ))}
            </ul>
          </div>
        )}
        <div className="rounded-2xl border border-line bg-card p-3.5">
          <div className="mb-2 text-xs text-muted">Personal bests</div>
          <ul className="space-y-1.5 text-sm">
            <li className="flex justify-between gap-2">
              <span>Fastest session average</span>
              <span className="tnum font-semibold">
                {h.bests.fastestSessionAvg ? (
                  <a {...linkProps(`/progress/session/${encodeURIComponent(h.bests.fastestSessionAvg.sessionId)}`)} className="hover:underline">
                    {fmtSec(h.bests.fastestSessionAvg.ms)} <span className="font-normal text-muted">· {dateFmt(h.bests.fastestSessionAvg.start)}</span>
                  </a>
                ) : (
                  '–'
                )}
              </span>
            </li>
            <li className="flex justify-between gap-2">
              <span>Longest answer streak</span>
              <span className="tnum font-semibold">{h.bests.longestStreak || '–'}</span>
            </li>
            <li className="flex justify-between gap-2">
              <span>Most answers in a session</span>
              <span className="tnum font-semibold">
                {h.bests.mostAnswers?.n ? (
                  <a {...linkProps(`/progress/session/${encodeURIComponent(h.bests.mostAnswers.sessionId)}`)} className="hover:underline">
                    {h.bests.mostAnswers.n} <span className="font-normal text-muted">· {dateFmt(h.bests.mostAnswers.start)}</span>
                  </a>
                ) : (
                  '–'
                )}
              </span>
            </li>
          </ul>
          {!ops.length && <p className="mt-2 text-xs text-muted">Fastest session needs at least 10 correct answers.</p>}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- time series

function SessionChart({ stats, c }: { stats: Stats; c: ChartColors }) {
  const data = stats.sessions
    .filter((s) => s.avgMs != null)
    .slice(0, 60)
    .reverse()
    .map((s, i) => ({ ...s, i, label: dateFmt(s.start) }));
  if (data.length < 2)
    return (
      <Card title="Average time per session">
        <Empty>Your session chart appears after two sessions.</Empty>
      </Card>
    );
  const cur = data.find((d) => d.current);
  return (
    <ChartBox
      title="Average time per session"
      subtitle="Per correct answer — lower is better. Hover for accuracy."
      height={240}
      legend={
        <>
          <LegendItem color={c.s1} label="Average" />
          <LegendItem color={c.ink} label="Median" dashed />
        </>
      }
    >
      <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid stroke={c.grid} vertical={false} />
        <XAxis dataKey="i" {...axisProps(c)} tickFormatter={(i) => data[i]?.label ?? ''} minTickGap={24} />
        <YAxis {...axisProps(c)} tickFormatter={sec} width={44} domain={['auto', 'auto']} />
        <Tooltip
          cursor={{ stroke: c.axis }}
          content={({ active, payload }) => {
            const d = payload?.[0]?.payload as (typeof data)[number] | undefined;
            if (!active || !d) return null;
            return (
              <TipBox
                title={`${dateFmt(d.start)} ${timeFmt(d.start)}${d.current ? ' · now' : ''}`}
                rows={[
                  { color: c.s1, label: 'Average', value: fmtSec(d.avgMs) },
                  { label: 'Median', value: fmtSec(d.medianMs) },
                  { label: 'Accuracy', value: fmtPct(d.acc) },
                  { label: 'Answers', value: d.n },
                ]}
              />
            );
          }}
        />
        {cur && <ReferenceLine x={cur.i} stroke={c.accent} strokeDasharray="2 3" />}
        <Line dataKey="medianMs" stroke={c.ink} strokeWidth={1.5} strokeDasharray="4 4" dot={false} connectNulls isAnimationActive={false} />
        <Line
          dataKey="avgMs"
          stroke={c.s1}
          strokeWidth={2}
          isAnimationActive={false}
          dot={(p: { cx?: number; cy?: number; payload?: (typeof data)[number]; index?: number }) => (
            <circle
              key={p.index}
              cx={p.cx}
              cy={p.cy}
              r={p.payload?.current ? 5 : 3}
              fill={p.payload?.current ? c.card : c.s1}
              stroke={c.s1}
              strokeWidth={2}
            />
          )}
          activeDot={{ r: 5, stroke: c.card, strokeWidth: 2 }}
        />
      </LineChart>
    </ChartBox>
  );
}

function PaceChart({ stats, c }: { stats: Stats; c: ChartColors }) {
  const data = stats.daily.filter((d) => d.paceMs != null).map((d) => ({ ...d, label: dateFmt(d.ts) }));
  if (data.length < 2)
    return (
      <Card title="Pace over time">
        <Empty>Needs a few days of practice (8+ correct answers).</Empty>
      </Card>
    );
  return (
    <ChartBox title="Pace over time" subtitle="Rolling median of your last 40 correct answers, end of each day">
      <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid stroke={c.grid} vertical={false} />
        <XAxis dataKey="label" {...axisProps(c)} minTickGap={24} />
        <YAxis {...axisProps(c)} tickFormatter={sec} width={44} domain={['auto', 'auto']} />
        <Tooltip cursor={{ stroke: c.axis }} content={({ active, payload }) => {
          const d = payload?.[0]?.payload as (typeof data)[number] | undefined;
          return active && d ? <TipBox title={new Date(d.ts).toDateString()} rows={[{ color: c.s1, label: 'Pace', value: fmtSec(d.paceMs) }, { label: 'Day average', value: fmtSec(d.avgMs) }]} /> : null;
        }} />
        <Line dataKey="paceMs" stroke={c.s1} strokeWidth={2} dot={data.length < 20 ? { r: 3, fill: c.s1 } : false} isAnimationActive={false} />
      </LineChart>
    </ChartBox>
  );
}

function AccuracyChart({ stats, c }: { stats: Stats; c: ChartColors }) {
  const data = stats.daily.map((d) => ({ ...d, label: dateFmt(d.ts), accPct: d.acc == null ? null : d.acc * 100 }));
  if (data.length < 2)
    return (
      <Card title="Accuracy over time">
        <Empty>Needs at least two days of practice.</Empty>
      </Card>
    );
  return (
    <ChartBox title="Accuracy over time" subtitle="Share of answers right, per day">
      <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid stroke={c.grid} vertical={false} />
        <XAxis dataKey="label" {...axisProps(c)} minTickGap={24} />
        <YAxis {...axisProps(c)} tickFormatter={(v) => `${v}%`} width={44} domain={[(min: number) => Math.max(0, Math.floor(min / 10) * 10), 100]} />
        <Tooltip cursor={{ stroke: c.axis }} content={({ active, payload }) => {
          const d = payload?.[0]?.payload as (typeof data)[number] | undefined;
          return active && d ? <TipBox title={new Date(d.ts).toDateString()} rows={[{ color: c.s1, label: 'Accuracy', value: fmtPct(d.acc) }, { label: 'Answers', value: d.answers }]} /> : null;
        }} />
        <Line dataKey="accPct" stroke={c.s1} strokeWidth={2} dot={data.length < 20 ? { r: 3, fill: c.s1 } : false} isAnimationActive={false} />
      </LineChart>
    </ChartBox>
  );
}

function AnswersPerDay({ stats, c }: { stats: Stats; c: ChartColors }) {
  const data = stats.daily.map((d) => ({ ...d, label: dateFmt(d.ts) }));
  return (
    <ChartBox title="Answers per day" height={180}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }} barCategoryGap={2}>
        <CartesianGrid stroke={c.grid} vertical={false} />
        <XAxis dataKey="label" {...axisProps(c)} minTickGap={24} />
        <YAxis {...axisProps(c)} width={44} allowDecimals={false} />
        <Tooltip cursor={{ fill: c.grid, opacity: 0.5 }} content={({ active, payload }) => {
          const d = payload?.[0]?.payload as (typeof data)[number] | undefined;
          return active && d ? <TipBox title={new Date(d.ts).toDateString()} rows={[{ color: c.s1, label: 'Answers', value: d.answers }, { label: 'Correct', value: d.correct }]} /> : null;
        }} />
        <Bar dataKey="answers" fill={c.s1} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
      </BarChart>
    </ChartBox>
  );
}

// ---------------------------------------------------------------- levels & mastery over time

function LevelTimeline({ stats, c, type }: { stats: Stats; c: ChartColors; type: StatsType }) {
  const ops: Op[] = type === 'all' ? OPS : [type as Op];
  const present = ops.filter((op) => stats.levelTimeline.some((l) => l.op === op));
  if (!present.length)
    return (
      <Card title="Level progression">
        <Empty>Levels you reach will show up here.</Empty>
      </Card>
    );
  const now = Date.now();
  // step series per op: running max level by time
  const series = present.map((op) => {
    let best = 0;
    const pts = stats.levelTimeline
      .filter((l) => l.op === op)
      .map((l) => ((best = Math.max(best, l.level)), { ts: l.ts, level: best }));
    pts.push({ ts: now, level: best });
    return { op, pts };
  });
  return (
    <ChartBox
      title="Level progression"
      subtitle="When each level was first reached"
      legend={present.length > 1 ? present.map((op) => <LegendItem key={op} color={c[opColorKey[op]]} label={TYPE_NAMES[op]} />) : undefined}
    >
      <LineChart margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid stroke={c.grid} vertical={false} />
        <XAxis dataKey="ts" type="number" scale="time" domain={['dataMin', 'dataMax']} {...axisProps(c)} tickFormatter={(t) => dateFmt(t)} minTickGap={24} />
        <YAxis dataKey="level" type="number" {...axisProps(c)} width={36} allowDecimals={false} domain={[1, (m: number) => Math.max(m + 1, 3)]} />
        <Tooltip cursor={{ stroke: c.axis }} content={({ active, payload }) => {
          const d = payload?.[0]?.payload as { ts: number; level: number } | undefined;
          return active && d ? <TipBox title={new Date(d.ts).toDateString()} rows={payload!.map((p) => ({ color: p.color as string, label: String(p.name), value: `Level ${(p.payload as { level: number }).level}` }))} /> : null;
        }} />
        {series.map((s) => (
          <Line key={s.op} data={s.pts} dataKey="level" name={TYPE_NAMES[s.op]} type="stepAfter" stroke={c[opColorKey[s.op]]} strokeWidth={2} dot={{ r: 3, fill: c[opColorKey[s.op]] }} isAnimationActive={false} />
        ))}
      </LineChart>
    </ChartBox>
  );
}

function MasteryOverTime({ stats, c, type }: { stats: Stats; c: ChartColors; type: StatsType }) {
  const ops: Op[] = type === 'all' ? OPS.filter((op) => stats.masteryOverTime.some((d) => d[op] > 0)) : [type as Op];
  const data = stats.masteryOverTime.map((d) => ({ ...d, label: dateFmt(d.ts) }));
  if (data.length < 2 || !ops.length)
    return (
      <Card title="Mastered facts over time">
        <Empty>Facts become mastered after 3 at-pace answers in a row.</Empty>
      </Card>
    );
  return (
    <ChartBox
      title="Mastered facts over time"
      subtitle="Facts answered at pace 3× in a row"
      legend={ops.length > 1 ? ops.map((op) => <LegendItem key={op} color={c[opColorKey[op]]} label={TYPE_NAMES[op]} />) : undefined}
    >
      <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid stroke={c.grid} vertical={false} />
        <XAxis dataKey="label" {...axisProps(c)} minTickGap={24} />
        <YAxis {...axisProps(c)} width={40} allowDecimals={false} />
        <Tooltip cursor={{ stroke: c.axis }} content={({ active, payload }) => {
          const d = payload?.[0]?.payload as (typeof data)[number] | undefined;
          return active && d ? <TipBox title={new Date(d.ts).toDateString()} rows={ops.map((op) => ({ color: c[opColorKey[op]], label: TYPE_NAMES[op], value: d[op] }))} /> : null;
        }} />
        {ops.map((op) => (
          <Line key={op} dataKey={op} name={TYPE_NAMES[op]} stroke={c[opColorKey[op]]} strokeWidth={2} dot={false} isAnimationActive={false} />
        ))}
      </LineChart>
    </ChartBox>
  );
}

// ---------------------------------------------------------------- per table / per fact

function PerTable({ stats, c }: { stats: Stats; c: ChartColors }) {
  const data = stats.perTable.filter((t) => t.avgMs != null);
  const avgAll = data.reduce((s, t) => s + (t.avgMs ?? 0) * t.n, 0) / Math.max(1, data.reduce((s, t) => s + t.n, 0));
  return (
    <ChartBox title="Average time by table" subtitle="Which tables are hardest — taller is slower" height={200}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }} barCategoryGap={3}>
        <CartesianGrid stroke={c.grid} vertical={false} />
        <XAxis dataKey="label" {...axisProps(c)} interval={0} />
        <YAxis {...axisProps(c)} tickFormatter={sec} width={44} />
        <ReferenceLine y={avgAll} stroke={c.ink} strokeDasharray="4 4" label={{ value: 'avg', fill: c.ink, fontSize: 10, position: 'right' }} />
        <Tooltip cursor={{ fill: c.grid, opacity: 0.5 }} content={({ active, payload }) => {
          const d = payload?.[0]?.payload as (typeof data)[number] | undefined;
          return active && d ? <TipBox title={`Table ${d.label}`} rows={[{ color: c.s1, label: 'Avg time', value: fmtSec(d.avgMs) }, { label: 'Accuracy', value: fmtPct(d.acc) }, { label: 'Answers', value: d.n }]} /> : null;
        }} />
        <Bar dataKey="avgMs" fill={c.s1} radius={[4, 4, 0, 0]} maxBarSize={32} isAnimationActive={false} />
      </BarChart>
    </ChartBox>
  );
}

function FactHeatmap({ stats, type }: { stats: Stats; type: StatsType }) {
  const c = useChartColors();
  const events = useEvents();
  const max = useStore((s) => s.settings.max);
  const opsWithData = OPS.filter((op) => stats.facts.some((f) => f.op === op));
  const [opPick, setOpPick] = useState<Op>(opsWithData[0] ?? '×');
  const op: Op = type === 'all' || type === 'chain' ? (opsWithData.includes(opPick) ? opPick : opsWithData[0] ?? '×') : type;
  const [metric, setMetric] = useState<'time' | 'acc'>('time');
  const [sel, setSel] = useState<string | null>(null);

  const byKey = new Map(stats.facts.filter((f) => f.op === op).map((f) => [f.key, f]));
  const facts = [...byKey.values()];
  const rows = Array.from({ length: max }, (_, i) => i + 1);
  for (let k = 1; k <= max; k++) if (facts.some((f) => f.a === -k)) rows.push(-k);
  const times = facts.map((f) => f.avgMs).filter((x): x is number => x != null).sort((a, b) => a - b);
  const lo = times[0] ?? 0;
  const hi = times[Math.floor(times.length * 0.95)] ?? lo + 1;
  const color = (f: FactStat | undefined) => {
    if (!f) return undefined;
    const v = metric === 'time' ? (f.avgMs == null ? 1 : Math.min(1, (f.avgMs - lo) / Math.max(1, hi - lo))) : 1 - (f.acc ?? 0);
    return c.seq[Math.min(6, Math.round(v * 6))];
  };
  const hist = sel && events ? factHistory(events, sel) : null;

  return (
    <Card
      title="Every fact"
      action={<Segmented label="Colour by" size="sm" value={metric} onChange={setMetric} options={[{ value: 'time', label: 'Time' }, { value: 'acc', label: 'Misses' }]} />}
    >
      {(type === 'all' || type === 'chain') && opsWithData.length > 1 && (
        <div className="mb-3">
          <Segmented label="Table type" size="sm" value={op} onChange={(v) => (setOpPick(v), setSel(null))} options={opsWithData.map((o) => ({ value: o, label: TYPE_NAMES[o] }))} />
        </div>
      )}
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <div className="tnum grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${max + 1}, minmax(20px, 1fr))`, minWidth: (max + 1) * 22 }}>
          <div className="grid place-items-center text-xs font-bold text-muted">{op}</div>
          {rows.slice(0, max).map((b) => (
            <div key={b} className="grid place-items-center text-[11px] font-semibold text-muted">{b}</div>
          ))}
          {rows.map((a) => [
            <div key={`h${a}`} className="grid place-items-center text-[11px] font-semibold text-muted">{fmtNum(a)}</div>,
            ...Array.from({ length: max }, (_, i) => {
              const key = factKey(op, a, i + 1);
              const f = byKey.get(key);
              const bg = color(f);
              const dark = bg && (bg === c.seq[4] || bg === c.seq[5] || bg === c.seq[6]);
              const label = f ? `${f.text}: ${fmtSec(f.avgMs)} avg, ${fmtPct(f.acc)} right, ${f.n} answers` : `${factText(op, a, i + 1)}: no answers`;
              return (
                <button
                  key={key}
                  type="button"
                  title={label}
                  aria-label={label}
                  onClick={() => setSel(sel === key ? null : key)}
                  className={cx('grid aspect-square place-items-center rounded-[5px] text-[9px] leading-none', !f && 'bg-card-2', sel === key && 'ring-2 ring-accent')}
                  style={bg ? { background: bg, color: dark ? '#fff' : undefined } : undefined}
                >
                  {f ? (metric === 'time' ? (f.avgMs != null ? (f.avgMs / 1000).toFixed(1) : '✗') : f.wrong || '') : ''}
                </button>
              );
            }),
          ])}
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between text-xs text-muted">
        <span>{metric === 'time' ? `Avg seconds per fact · ${fmtSec(lo)} → ${fmtSec(hi)}+` : 'Number of misses per fact'}</span>
        <span className="flex items-center gap-1">
          {metric === 'time' ? 'Fast' : 'Few'}
          {c.seq.map((col, i) => (
            <span key={i} className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: col }} />
          ))}
          {metric === 'time' ? 'Slow' : 'Many'}
        </span>
      </div>
      {hist && <FactDetail hist={hist} c={c} onClose={() => setSel(null)} />}
    </Card>
  );
}

function FactDetail({ hist, c, onClose }: { hist: NonNullable<ReturnType<typeof factHistory>>; c: ChartColors; onClose: () => void }) {
  const pts = hist.points.map((p, i) => ({ ...p, i }));
  const answer = hist.op === '+' ? hist.a + hist.b : hist.op === '×' ? hist.a * hist.b : hist.b;
  return (
    <div className="anim-rise mt-3 rounded-xl border border-line bg-card-2 p-3" role="region" aria-label={`History of ${hist.text}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="tnum text-lg font-semibold">
            {hist.text} = {fmtNum(answer)}
          </div>
          <div className="text-xs text-muted">
            {hist.points.length} answers (all time) · {hist.mistakes} mistakes{hist.skipped ? ` (${hist.skipped} skipped)` : ''}
          </div>
        </div>
        <button type="button" onClick={onClose} className="rounded p-1 text-muted hover:text-ink" aria-label="Close fact history">
          ✕
        </button>
      </div>
      {pts.length > 1 && (
        <div className="mt-2 h-24">
          <ResponsiveContainer width="100%" height="100%"><LineChart data={pts} margin={{ top: 6, right: 6, left: 6, bottom: 0 }}>
            <YAxis hide domain={['auto', 'auto']} />
            <Tooltip cursor={{ stroke: c.axis }} content={({ active, payload }) => {
              const d = payload?.[0]?.payload as (typeof pts)[number] | undefined;
              return active && d ? <TipBox title={`${dateFmt(d.ts)} ${timeFmt(d.ts)}`} rows={[{ label: d.correct ? (d.atPace ? 'At pace' : 'Slow') : 'Missed', value: d.ms != null ? fmtSec(d.ms) : '✗' }]} /> : null;
            }} />
            <Line dataKey="ms" stroke={c.s1} strokeWidth={2} connectNulls isAnimationActive={false}
              dot={(p: { cx?: number; cy?: number; index?: number; payload?: (typeof pts)[number] }) => <circle key={p.index} cx={p.cx} cy={p.cy} r={3} fill={p.payload?.atPace ? c.s1 : c.card} stroke={c.s1} strokeWidth={1.5} />} />
          </LineChart></ResponsiveContainer>
        </div>
      )}
      {hist.wrongAnswers.length > 0 && (
        <p className="mt-2 text-sm">
          <span className="text-muted">Wrong answers given: </span>
          {hist.wrongAnswers.map((w) => (
            <span key={w.given} className="tnum mr-2 inline-block rounded-full bg-bad-soft px-2 py-0.5 text-bad">
              {w.given} <small>×{w.count}</small>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

function FactList({ title, items, empty }: { title: string; items: { key: string; left: ReactNode; right: ReactNode }[]; empty: string }) {
  return (
    <Card title={title}>
      {items.length ? (
        <ol className="space-y-1 text-sm">
          {items.map((it, i) => (
            <li key={it.key} className="flex items-baseline gap-2 border-t border-line/60 pt-1 first:border-0 first:pt-0">
              <span className="tnum w-5 text-right text-xs text-muted">{i + 1}</span>
              <span className="tnum flex-1 font-medium">{it.left}</span>
              <span className="tnum text-right text-muted">{it.right}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted">{empty}</p>
      )}
    </Card>
  );
}

function FactLists({ stats }: { stats: Stats }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {stats.facts.length > 0 && (
        <>
          <FactList title="Slowest facts" empty="Not enough answers yet." items={stats.slowest.map((f) => ({ key: f.key, left: f.text, right: <>{fmtSec(f.avgMs)} <small>· {f.correct}×</small></> }))} />
          <FactList title="Most missed" empty="No mistakes in this range. 🎯" items={stats.mostMissed.map((f) => ({ key: f.key, left: f.text, right: <>{f.wrong} missed <small>· {fmtPct(f.wrong / f.n)}</small></> }))} />
          <FactList
            title="Most improved"
            empty="Practise a fact 4+ times to see improvement."
            items={stats.mostImproved.map((x) => ({ key: x.fact.key, left: x.fact.text, right: <><span className="text-good-ink">▼ {fmtSec(x.drop)}</span> <small>{fmtSec(x.before)} → {fmtSec(x.after)}</small></> }))}
          />
        </>
      )}
      <FactList
        title="Common mistakes"
        empty="No wrong answers in this range."
        items={stats.mistakes.map((m) => ({
          key: `${m.question}|${m.given}`,
          left: <>{m.question} → answered <span className="text-bad">{m.given}</span></>,
          right: <>×{m.count} <small>(is {fmtNum(m.correctAnswer)})</small></>,
        }))}
      />
    </div>
  );
}

// ---------------------------------------------------------------- distributions

function TimeOfDay({ stats, c }: { stats: Stats; c: ChartColors }) {
  const data = stats.byHour.map((h) => ({ ...h, label: `${h.hour}h`, accPct: h.acc == null ? null : h.acc * 100 }));
  const tip = ({ active, payload }: { active?: boolean; payload?: readonly { payload?: unknown }[] }) => {
    const d = payload?.[0]?.payload as (typeof data)[number] | undefined;
    return active && d && d.n ? <TipBox title={`${d.hour}:00–${d.hour}:59`} rows={[{ label: 'Avg time', value: fmtSec(d.avgMs) }, { label: 'Accuracy', value: fmtPct(d.acc) }, { label: 'Answers', value: d.n }]} /> : null;
  };
  return (
    <figure className="rounded-2xl border border-line bg-card p-4">
      <figcaption className="mb-2">
        <div className="text-[15px] font-semibold">Time of day</div>
        <div className="text-xs text-muted">When are you sharpest? Average time (top) and accuracy (bottom) by hour.</div>
      </figcaption>
      <div className="h-32">
        <ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{ top: 4, right: 8, left: -12, bottom: 0 }} barCategoryGap={1}>
          <YAxis {...axisProps(c)} tickFormatter={sec} width={44} />
          <XAxis dataKey="label" hide />
          <Tooltip cursor={{ fill: c.grid, opacity: 0.5 }} content={tip} />
          <Bar dataKey="avgMs" fill={c.s1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart></ResponsiveContainer>
      </div>
      <div className="h-28">
        <ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{ top: 4, right: 8, left: -12, bottom: 0 }} barCategoryGap={1}>
          <YAxis {...axisProps(c)} tickFormatter={(v) => `${v}%`} width={44} domain={[0, 100]} ticks={[0, 50, 100]} />
          <XAxis dataKey="label" {...axisProps(c)} interval={2} />
          <Tooltip cursor={{ fill: c.grid, opacity: 0.5 }} content={tip} />
          <Bar dataKey="accPct" fill={c.s1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart></ResponsiveContainer>
      </div>
    </figure>
  );
}

function Histogram({ stats, c }: { stats: Stats; c: ChartColors }) {
  return (
    <ChartBox title="Speed distribution" subtitle="How long your correct answers take">
      <BarChart data={stats.histogram} margin={{ top: 8, right: 8, left: -12, bottom: 0 }} barCategoryGap={2}>
        <CartesianGrid stroke={c.grid} vertical={false} />
        <XAxis dataKey="label" {...axisProps(c)} minTickGap={12} />
        <YAxis {...axisProps(c)} width={44} allowDecimals={false} />
        <Tooltip cursor={{ fill: c.grid, opacity: 0.5 }} content={({ active, payload }) => {
          const d = payload?.[0]?.payload as Stats['histogram'][number] | undefined;
          return active && d ? <TipBox title={d.to === Infinity ? `${sec(d.from)} or more` : `${(d.from / 1000).toFixed(2)}–${(d.to / 1000).toFixed(2)}s`} rows={[{ color: c.s1, label: 'Answers', value: d.count }]} /> : null;
        }} />
        <Bar dataKey="count" fill={c.s1} radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ChartBox>
  );
}

function ChainCharts({ stats, c }: { stats: Stats; c: ChartColors }) {
  const byCount = stats.chainsByCount.map((x) => ({ ...x, label: `${x.count} numbers` }));
  if (!byCount.some((x) => x.n)) return null;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <ChartBox title="Chains: time by length" subtitle="Average time per correct chain" height={200}>
        <BarChart data={byCount} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid stroke={c.grid} vertical={false} />
          <XAxis dataKey="count" {...axisProps(c)} />
          <YAxis {...axisProps(c)} tickFormatter={sec} width={44} />
          <Tooltip cursor={{ fill: c.grid, opacity: 0.5 }} content={({ active, payload }) => {
            const d = payload?.[0]?.payload as (typeof byCount)[number] | undefined;
            return active && d ? <TipBox title={d.label} rows={[{ color: c.s1, label: 'Avg time', value: fmtSec(d.avgMs) }, { label: 'Accuracy', value: fmtPct(d.acc) }, { label: 'Answers', value: d.n }]} /> : null;
          }} />
          <Bar dataKey="avgMs" fill={c.s1} radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false} />
        </BarChart>
      </ChartBox>
      <Card title="Chains: by operation mix">
        <table className="tnum w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="pb-1 font-medium">Operations</th>
              <th className="pb-1 text-right font-medium">Answers</th>
              <th className="pb-1 text-right font-medium">Right</th>
              <th className="pb-1 text-right font-medium">Avg</th>
            </tr>
          </thead>
          <tbody>
            {stats.chainsByMix.map((m) => (
              <tr key={m.mix} className="border-t border-line/60">
                <td className="py-1 font-medium">{m.mix}</td>
                <td className="py-1 text-right">{m.n}</td>
                <td className="py-1 text-right">{fmtPct(m.acc)}</td>
                <td className="py-1 text-right">{fmtSec(m.avgMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- sessions list

function SessionsList({ stats }: { stats: Stats }) {
  const [limit, setLimit] = useState(20);
  const rows = stats.sessions.slice(0, limit);
  return (
    <Card title={`Sessions (${stats.sessions.length})`}>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">No sessions in this range.</p>
      ) : (
        <ul className="-mx-2">
          {rows.map((s) => {
            const lvl = Object.entries(s.levels)
              .filter(([, v]) => v != null)
              .map(([op, v]) => `${op} L${v}`)
              .join(' ');
            return (
              <li key={s.id}>
                <a
                  {...linkProps(`/progress/session/${encodeURIComponent(s.id)}`)}
                  className="grid grid-cols-[1fr_auto] items-center gap-x-3 rounded-xl px-2 py-2.5 hover:bg-card-2 sm:grid-cols-[1.4fr_repeat(4,minmax(0,1fr))]"
                >
                  <span className="min-w-0">
                    <span className={cx('block font-medium', s.current && 'text-accent')}>
                      {dateFmt(s.start)} · {timeFmt(s.start)}
                      {s.current && ' · now'}
                    </span>
                    <span className="block text-xs text-muted">
                      {fmtDuration(s.durationMs)}
                      {lvl && ` · ${lvl}`}
                      {s.imported && ' · imported'}
                    </span>
                  </span>
                  <span className="tnum text-right sm:order-last">
                    <b>{fmtSec(s.avgMs)}</b>
                    <span className="block">
                      <Delta value={s.delta} />
                    </span>
                  </span>
                  <span className="tnum hidden text-sm sm:block">{s.n} answers</span>
                  <span className="tnum hidden text-sm sm:block">{fmtPct(s.acc)} right</span>
                  <span className="tnum hidden text-sm text-muted sm:block">{fmtPct(s.fastRate)} at pace</span>
                  <span className="tnum col-span-2 text-xs text-muted sm:hidden">
                    {s.n} answers · {fmtPct(s.acc)} right · {fmtPct(s.fastRate)} at pace
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
      {stats.sessions.length > limit && (
        <button type="button" className="mt-2 w-full rounded-xl py-2 text-sm text-accent hover:bg-accent-soft" onClick={() => setLimit((l) => l + 30)}>
          Show more
        </button>
      )}
    </Card>
  );
}
