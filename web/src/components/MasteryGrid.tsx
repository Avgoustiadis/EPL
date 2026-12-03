import { activeTables, factKey, factText, factWeight, fmtNum, fmtSec, TYPE_NAMES, type MasteryEntry } from '@qat/shared';
import { Fragment, useMemo, useState } from 'react';
import { useLevelInfo } from '../engine/hooks';
import { clearProgress, useStore } from '../engine/store';
import { cx } from '../lib/util';
import { Card, ConfirmButton } from './ui';

type CellState = 'none' | 'missed' | 'slow' | 'pace' | 'mastered';
export function cellState(m: MasteryEntry | undefined): CellState {
  if (!m || m.deleted) return 'none';
  if (m.streak >= 3) return 'mastered';
  if (m.last === 2) return 'pace';
  if (m.last === 1) return 'slow';
  return 'missed';
}
const STATE_LABEL: Record<CellState, string> = {
  none: 'not seen',
  missed: 'missed last time',
  slow: 'slower than your usual pace',
  pace: 'at your pace',
  mastered: 'mastered (at pace 3× in a row)',
};
const STATE_CLASS: Record<CellState, string> = {
  none: 'bg-card-2 text-muted/70',
  missed: 'bg-bad-soft text-bad font-semibold',
  slow: 'bg-warn-soft text-warn',
  pace: 'bg-good-soft text-good-ink',
  mastered: 'bg-good text-card font-semibold',
};
/** non-colour marker so state isn't conveyed by colour alone */
const STATE_MARK: Partial<Record<CellState, string>> = { missed: '✗', mastered: '★' };

export default function MasteryGrid() {
  const settings = useStore((s) => s.settings);
  const mastery = useStore((s) => s.mastery);
  const lv = useLevelInfo();
  const [sel, setSel] = useState<string | null>(null);
  const { op, max } = settings;

  const tables = useMemo(
    () => activeTables({ prog: settings.prog, levelIdx: lv.i, max, tsel: settings.tsel }),
    [settings.prog, settings.tsel, lv.i, max],
  );

  const rows = useMemo(() => {
    const r = Array.from({ length: max }, (_, i) => i + 1);
    for (let k = 1; k <= max; k++) {
      const a = -k;
      if (tables.includes(a) || Object.keys(mastery).some((key) => key.startsWith(`${op}|${a}|`) && !mastery[key].deleted)) r.push(a);
    }
    return r;
  }, [max, tables, mastery, op]);

  let mastered = 0,
    seen = 0;
  for (const a of rows)
    for (let b = 1; b <= max; b++) {
      const m = mastery[factKey(op, a, b)];
      if (m && !m.deleted) {
        seen++;
        if (m.streak >= 3) mastered++;
      }
    }

  const focus = useMemo(() => {
    const items: { key: string; w: number; text: string; why: string }[] = [];
    for (const a of tables)
      for (let b = 1; b <= max; b++) {
        const key = factKey(op, a, b);
        const m = mastery[key];
        if (!m || m.deleted) continue;
        const w = factWeight(m, lv.pace);
        if (w < 1.3) continue;
        items.push({ key, w, text: factText(op, a, b), why: m.last === 0 ? 'missed' : lv.pace && m.t ? fmtSec(m.t) : 'slow' });
      }
    return items.sort((x, y) => y.w - x.w).slice(0, 8);
  }, [tables, max, op, mastery, lv.pace]);

  const selInfo = sel ? (() => {
    const [, a, b] = sel.split('|').map(Number);
    const m = mastery[sel];
    const val = op === '+' ? a + b : op === '×' ? a * b : b;
    const st = cellState(m);
    return `${factText(op, a, b)} = ${fmtNum(val)} · ${STATE_LABEL[st]}${m && !m.deleted && m.t ? ` · ${fmtSec(m.t)} smoothed` : ''}${m && !m.deleted ? ` · seen ${m.seen}×` : ''}`;
  })() : null;

  return (
    <Card
      title={`${TYPE_NAMES[op]} mastery`}
      action={
        <ConfirmButton onConfirm={() => clearProgress(op)} variant="default">
          Clear progress
        </ConfirmButton>
      }
    >
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <div
          role="grid"
          aria-label={`${TYPE_NAMES[op]} facts`}
          className="tnum grid gap-[3px]"
          style={{ gridTemplateColumns: `repeat(${max + 1}, minmax(20px, 1fr))`, minWidth: (max + 1) * 22 }}
        >
          <div className="grid place-items-center text-xs font-bold text-muted">{op}</div>
          {Array.from({ length: max }, (_, i) => (
            <div key={i} className="grid place-items-center text-[11px] font-semibold text-muted">
              {i + 1}
            </div>
          ))}
          {rows.map((a) => (
            <Fragment key={a}>{renderRow(a)}</Fragment>
          ))}
        </div>
      </div>
      {selInfo && (
        <p className="mt-2 rounded-lg bg-card-2 px-3 py-2 text-sm" role="status">
          {selInfo}
        </p>
      )}
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="Legend">
        {(Object.keys(STATE_LABEL) as CellState[]).map((s) => (
          <li key={s} className="flex items-center gap-1.5">
            <span className={cx('grid h-3.5 w-3.5 place-items-center rounded text-[8px]', STATE_CLASS[s], s === 'none' && 'border border-line')}>{STATE_MARK[s]}</span>
            {STATE_LABEL[s]}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">
        <b className="text-ink">{mastered}</b> of {rows.length * max} facts mastered · {seen} practised.{' '}
        {lv.pace ? (
          <>
            Your usual pace: <b className="text-ink">{fmtSec(lv.pace)}</b> — anything slower than {fmtSec(lv.limit)} counts as slow.
          </>
        ) : (
          'Answer a few more to set your personal pace.'
        )}
      </p>
      {focus.length > 0 && (
        <div className="mt-3 text-sm">
          <span className="mr-1 font-semibold">Focusing on:</span>
          <span className="inline-flex flex-wrap gap-1.5 align-middle">
            {focus.map((f) => (
              <span key={f.key} className="tnum rounded-full bg-warn-soft px-2.5 py-0.5 whitespace-nowrap">
                {f.text} <small className="text-muted">{f.why}</small>
              </span>
            ))}
          </span>
        </div>
      )}
    </Card>
  );

  function renderRow(a: number) {
    return (
      <>
        <div className="grid place-items-center text-[11px] font-semibold text-muted">{fmtNum(a)}</div>
        {Array.from({ length: max }, (_, i) => {
          const b = i + 1;
          const key = factKey(op, a, b);
          const m = mastery[key];
          const st = cellState(m);
          const val = op === '+' ? a + b : op === '×' ? a * b : b;
          const label = `${factText(op, a, b)} = ${fmtNum(val)}, ${STATE_LABEL[st]}${m?.t && !m.deleted ? `, ${fmtSec(m.t)}` : ''}`;
          return (
            <button
              key={key}
              type="button"
              role="gridcell"
              aria-label={label}
              title={label}
              onClick={() => setSel(sel === key ? null : key)}
              className={cx(
                'relative grid aspect-square place-items-center rounded-[5px] text-[10px] leading-none sm:text-[11px]',
                STATE_CLASS[st],
                sel === key && 'ring-2 ring-accent',
                !tables.includes(a) && 'opacity-60',
              )}
            >
              {fmtNum(val)}
              {STATE_MARK[st] && <span className="absolute top-0 right-0.5 text-[7px] opacity-80" aria-hidden>{STATE_MARK[st]}</span>}
            </button>
          );
        })}
      </>
    );
  }
}
