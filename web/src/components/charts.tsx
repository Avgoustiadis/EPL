import { useEffect, useState, type ReactNode } from 'react';
import { ResponsiveContainer } from 'recharts';
import { cx } from '../lib/util';

export interface ChartColors {
  s1: string;
  s2: string;
  s3: string;
  grid: string;
  axis: string;
  ink: string;
  card: string;
  good: string;
  bad: string;
  accent: string;
  seq: string[];
}

function readColors(): ChartColors {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  return {
    s1: v('--series-1'),
    s2: v('--series-2'),
    s3: v('--series-3'),
    grid: v('--grid'),
    axis: v('--axis'),
    ink: v('--chart-ink'),
    card: v('--card'),
    good: v('--good'),
    bad: v('--bad'),
    accent: v('--accent'),
    seq: [1, 2, 3, 4, 5, 6, 7].map((i) => v(`--seq-${i}`)),
  };
}

/** Recharts needs concrete colours (SVG attributes can't use CSS vars); re-read on theme change. */
export function useChartColors(): ChartColors {
  const [c, setC] = useState(readColors);
  useEffect(() => {
    const obs = new MutationObserver(() => setC(readColors()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  return c;
}

/** Fixed colour per table type (identity follows the entity, never its rank). */
export const opColorKey = { '+': 's1', '−': 's2', '×': 's3' } as const;

export function ChartBox({ title, subtitle, children, height = 220, legend, className }: { title: string; subtitle?: string; children: ReactNode; height?: number; legend?: ReactNode; className?: string }) {
  return (
    <figure className={cx('rounded-2xl border border-line bg-card p-4', className)}>
      <figcaption className="mb-2">
        <div className="text-[15px] font-semibold">{title}</div>
        {subtitle && <div className="text-xs text-muted">{subtitle}</div>}
      </figcaption>
      {legend && <div className="mb-2 flex flex-wrap gap-3 text-xs text-muted">{legend}</div>}
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          {children as never}
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

export function LegendItem({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <svg width="16" height="8" aria-hidden>
        <line x1="0" y1="4" x2="16" y2="4" stroke={color} strokeWidth="2" strokeDasharray={dashed ? '3 3' : undefined} />
      </svg>
      {label}
    </span>
  );
}

/** Tooltip body in the system's text inks. */
export function TipBox({ title, rows }: { title: ReactNode; rows: { color?: string; label: ReactNode; value: ReactNode }[] }) {
  return (
    <div className="rounded-lg border border-line bg-card px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-semibold text-ink">{title}</div>
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-2 text-muted">
          {r.color && <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />}
          <span>{r.label}</span>
          <span className="tnum ml-auto pl-3 font-medium text-ink">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

export const axisProps = (c: ChartColors) => ({
  stroke: c.axis,
  tick: { fill: c.ink, fontSize: 11 },
  tickLine: false,
  axisLine: { stroke: c.axis },
});

/** GitHub-style practice calendar (last ~53 weeks). */
export function CalendarHeatmap({ days }: { days: { day: string; ts: number; answers: number }[] }) {
  const c = useChartColors();
  const [hover, setHover] = useState<(typeof days)[number] | null>(null);
  const max = Math.max(1, ...days.map((d) => d.answers));
  const level = (n: number) => (n === 0 ? -1 : Math.min(4, Math.floor((n / max) * 4.999)));
  const ramp = [c.seq[1], c.seq[2], c.seq[3], c.seq[4], c.seq[6]];
  const cell = 11,
    gap = 2;
  const weeks = Math.ceil(days.length / 7);
  const W = weeks * (cell + gap) + 24;
  const H = 7 * (cell + gap) + 16;
  const months: { x: number; label: string }[] = [];
  days.forEach((d, i) => {
    const date = new Date(d.ts);
    if (date.getDate() === 1) months.push({ x: 24 + Math.floor(i / 7) * (cell + gap), label: date.toLocaleDateString(undefined, { month: 'short' }) });
  });
  const total = days.reduce((s, d) => s + d.answers, 0);
  const active = days.filter((d) => d.answers > 0).length;
  return (
    <figure className="rounded-2xl border border-line bg-card p-4">
      <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[15px] font-semibold">Practice calendar</span>
        <span className="text-xs text-muted">
          {active} {active === 1 ? 'day' : 'days'} · {total.toLocaleString()} answers in the last year
        </span>
      </figcaption>
      <div className="overflow-x-auto" ref={(el) => { if (el) el.scrollLeft = el.scrollWidth; }}>
        <svg width={W} height={H} role="img" aria-label={`Practice calendar: ${active} days practised in the last year`}>
          {months.map((m, i) => (
            <text key={i} x={m.x} y={9} fontSize={10} fill={c.ink}>
              {m.label}
            </text>
          ))}
          {['M', 'W', 'F'].map((l, i) => (
            <text key={l} x={0} y={16 + (1 + i * 2) * (cell + gap) + 9} fontSize={9} fill={c.ink}>
              {l}
            </text>
          ))}
          {days.map((d, i) => {
            const lv = level(d.answers);
            return (
              <rect
                key={d.day}
                x={24 + Math.floor(i / 7) * (cell + gap)}
                y={16 + (i % 7) * (cell + gap)}
                width={cell}
                height={cell}
                rx={2}
                fill={lv < 0 ? c.grid : ramp[lv]}
                onMouseEnter={() => setHover(d)}
                onMouseLeave={() => setHover(null)}
                onClick={() => setHover(d)}
              >
                <title>{`${d.day}: ${d.answers} answers`}</title>
              </rect>
            );
          })}
        </svg>
      </div>
      <div className="mt-2 flex items-center justify-between text-xs text-muted">
        <span className="tnum">{hover ? `${new Date(hover.ts).toDateString()}: ${hover.answers} answers` : ' '}</span>
        <span className="flex items-center gap-1">
          Less
          {[c.grid, ...ramp].map((col, i) => (
            <span key={i} className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: col }} />
          ))}
          More
        </span>
      </div>
    </figure>
  );
}
