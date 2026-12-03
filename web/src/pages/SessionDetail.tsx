import { factText, fmtDuration, fmtNum, fmtPct, fmtSec, sessionTotals, TYPE_KEYS, TYPE_NAMES } from '@qat/shared';
import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts';
import { axisProps, ChartBox, TipBox, useChartColors } from '../components/charts';
import { Card, Empty } from '../components/ui';
import { useStore } from '../engine/store';
import { useSessionEvents } from '../engine/useEvents';
import { linkProps } from '../lib/router';
import { cx, dateFullFmt, timeFmt } from '../lib/util';

export default function SessionDetail({ id }: { id: string }) {
  const session = useStore((s) => s.sessions.find((x) => x.id === id));
  const isOpen = useStore((s) => s.openSessionId === id);
  const events = useSessionEvents(id);
  const c = useChartColors();

  if (!session)
    return (
      <Card>
        <Empty>
          Session not found.{' '}
          <a {...linkProps('/progress')} className="text-accent underline">
            Back to progress
          </a>
        </Empty>
      </Card>
    );

  const all = sessionTotals(session);
  const end = session.end ?? session.lastAnswerAt;
  const data = (events ?? []).map((e, i) => ({
    i: i + 1,
    ms: e.correct ? Math.min(e.ms, 10_000) : null,
    miss: e.correct ? null : Math.min(e.ms, 10_000),
    e,
  }));
  const qText = (e: (typeof data)[number]['e']) =>
    e.mode === 'tables' && e.op && e.a != null && e.b != null ? factText(e.op, e.a, e.b) : e.expression ?? '';

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <a {...linkProps('/progress')} className="inline-block text-sm text-accent">
        ← Progress
      </a>
      <Card>
        <h1 className="text-lg font-semibold">
          {dateFullFmt(session.start)} · {timeFmt(session.start)}
          {isOpen && <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent">in progress</span>}
        </h1>
        <p className="mt-1 text-sm text-muted">
          {fmtDuration(end - session.start)} · {all.n} answers · {fmtPct(all.acc)} right · avg {fmtSec(all.avg)} · best streak {session.best}
          {session.imported && ' · imported from the prototype (totals only)'}
        </p>
        <table className="tnum mt-3 w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="pb-1 font-medium">Type</th>
              <th className="pb-1 text-right font-medium">Answers</th>
              <th className="pb-1 text-right font-medium">Right</th>
              <th className="pb-1 text-right font-medium">At pace</th>
              <th className="pb-1 text-right font-medium">Avg</th>
              <th className="pb-1 text-right font-medium">Level</th>
            </tr>
          </thead>
          <tbody>
            {TYPE_KEYS.filter((k) => session.stats[k]?.n).map((k) => {
              const st = session.stats[k]!;
              const lvl = k !== 'chain' ? session.levels[k] : null;
              return (
                <tr key={k} className="border-t border-line/60">
                  <td className="py-1.5 font-medium">{TYPE_NAMES[k]}</td>
                  <td className="py-1.5 text-right">{st.n}</td>
                  <td className="py-1.5 text-right">{fmtPct(st.c / st.n)}</td>
                  <td className="py-1.5 text-right">{st.c ? fmtPct(st.fast / st.c) : '–'}</td>
                  <td className="py-1.5 text-right">{st.c ? fmtSec(st.t / st.c) : '–'}</td>
                  <td className="py-1.5 text-right">{lvl ?? '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      {data.length > 1 && (
        <ChartBox title="Time per question" subtitle="Filled dots are at pace · red marks are misses">
          <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid stroke={c.grid} vertical={false} />
            <XAxis dataKey="i" {...axisProps(c)} minTickGap={16} />
            <YAxis {...axisProps(c)} tickFormatter={(v) => `${(v / 1000).toFixed(1)}s`} width={44} />
            <Tooltip
              cursor={{ stroke: c.axis }}
              content={({ active, payload }) => {
                const d = payload?.[0]?.payload as (typeof data)[number] | undefined;
                if (!active || !d) return null;
                return (
                  <TipBox
                    title={`#${d.i} · ${qText(d.e)} = ${fmtNum(d.e.correctAnswer)}`}
                    rows={[
                      { label: d.e.correct ? (d.e.atPace ? 'At pace' : 'Slow') : d.e.skipped ? 'Skipped' : `Wrong (${d.e.givenAnswer})`, value: fmtSec(d.e.ms) },
                    ]}
                  />
                );
              }}
            />
            <Line
              dataKey="ms"
              stroke={c.s1}
              strokeWidth={2}
              connectNulls
              isAnimationActive={false}
              dot={(p: { cx?: number; cy?: number; index?: number; payload?: (typeof data)[number] }) =>
                p.cy == null ? <g key={p.index} /> : <circle key={p.index} cx={p.cx} cy={p.cy} r={3.5} fill={p.payload?.e.atPace ? c.s1 : c.card} stroke={c.s1} strokeWidth={1.5} />
              }
            />
            <Line
              dataKey="miss"
              stroke="none"
              isAnimationActive={false}
              dot={(p: { cx?: number; cy?: number; index?: number }) =>
                p.cy == null ? <g key={p.index} /> : (
                  <text key={p.index} x={p.cx} y={(p.cy ?? 0) + 4} textAnchor="middle" fontSize={12} fontWeight={700} fill={c.bad}>
                    ✗
                  </text>
                )
              }
            />
          </LineChart>
        </ChartBox>
      )}

      <Card title="Every answer">
        {events == null ? (
          <Empty>Loading…</Empty>
        ) : events.length === 0 ? (
          <p className="text-sm text-muted">{session.imported ? 'This session was imported with totals only.' : 'No answers stored on this device for this session yet.'}</p>
        ) : (
          <div className="-mx-2 overflow-x-auto">
            <table className="tnum w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="px-2 pb-1 font-medium">#</th>
                  <th className="px-2 pb-1 font-medium">Question</th>
                  <th className="px-2 pb-1 text-right font-medium">Answer</th>
                  <th className="px-2 pb-1 text-right font-medium">Time</th>
                  <th className="px-2 pb-1 font-medium">Result</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e, i) => (
                  <tr key={e.id} className="border-t border-line/60">
                    <td className="px-2 py-1 text-muted">{i + 1}</td>
                    <td className="px-2 py-1">
                      {qText(e)} = {fmtNum(e.correctAnswer)}
                    </td>
                    <td className={cx('px-2 py-1 text-right', !e.correct && 'text-bad')}>{e.givenAnswer == null ? '—' : e.givenAnswer.replace(/^-/, '−')}</td>
                    <td className="px-2 py-1 text-right">{fmtSec(e.ms)}</td>
                    <td className="px-2 py-1">
                      {e.correct ? (
                        e.mode === 'chain' ? (
                          <span className="text-good-ink">✓ right</span>
                        ) : e.atPace ? (
                          <span className="text-good-ink">✓ at pace</span>
                        ) : (
                          <span className="text-warn">✓ slow</span>
                        )
                      ) : e.skipped ? (
                        <span className="text-muted">↷ skipped</span>
                      ) : (
                        <span className="text-bad">✗ wrong</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
