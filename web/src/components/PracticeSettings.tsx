import { CHAIN_RUN_TO_LEVEL, OPS, TYPE_NAMES, type Op } from '@qat/shared';
import { useState } from 'react';
import { useLevelInfo } from '../engine/hooks';
import { updateSettings, useStore } from '../engine/store';
import { cx } from '../lib/util';
import { Chip, Field, Segmented, Select, Toggle } from './ui';

const OP_LABEL: Record<Op, string> = { '+': 'Addition +', '−': 'Subtraction −', '×': 'Multiplication ×' };

function Summary() {
  const s = useStore((x) => x.settings);
  const chainRun = useStore((x) => x.chainRun);
  const lv = useLevelInfo();
  if (s.mode === 'chain')
    return (
      <>
        {s.chainCount} numbers · {s.chainOps.join(' ')} · up to {s.chainMax}
        {s.chainAuto && s.chainCount < 6 && (
          <span className="text-muted">
            {' '}
            · {chainRun}/{CHAIN_RUN_TO_LEVEL} to next level
          </span>
        )}
      </>
    );
  return (
    <>
      {TYPE_NAMES[s.op]} ·{' '}
      {s.prog === 'levels'
        ? `Level ${lv.i + 1}: ${lv.name}`
        : `tables ${s.tsel.filter((n) => n <= s.max).sort((a, b) => a - b).join(', ')}`}
      {s.weakOnly && <span className="text-muted"> · weak facts only</span>}
    </>
  );
}

export default function PracticeSettings() {
  const s = useStore((x) => x.settings);
  const [open, setOpen] = useState(false);

  return (
    <div className="mb-3">
      <div className="flex items-center gap-2">
        <Segmented
          label="Mode"
          value={s.mode}
          onChange={(mode) => updateSettings({ mode })}
          options={[
            { value: 'tables', label: 'Tables' },
            { value: 'chain', label: 'Number chains' },
          ]}
        />
        <button
          type="button"
          aria-expanded={open}
          aria-controls="practice-settings"
          onClick={() => setOpen((o) => !o)}
          className="ml-auto flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm text-muted hover:bg-card-2 hover:text-ink"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4" />
          </svg>
          Options
          <span className={cx('transition-transform', open && 'rotate-180')} aria-hidden>
            ▾
          </span>
        </button>
      </div>
      <p className="mt-2 truncate px-1 text-[13px]">
        <Summary />
      </p>

      {open && (
        <div id="practice-settings" className="anim-rise mt-2 space-y-4 rounded-2xl border border-line bg-card p-4">
          {s.mode === 'tables' ? (
            <>
              <div className="flex flex-wrap gap-x-6 gap-y-4">
                <Field label="Table type">
                  <div className="flex flex-wrap gap-1.5">
                    {OPS.map((op) => (
                      <Chip key={op} on={s.op === op} onClick={() => updateSettings({ op })}>
                        {OP_LABEL[op]}
                      </Chip>
                    ))}
                  </div>
                </Field>
                <Field label="Up to">
                  <Select label="Up to" value={s.max} options={[10, 12, 15, 20]} onChange={(max) => updateSettings({ max })} />
                </Field>
              </div>
              <Field label="Progression">
                <div className="flex flex-wrap gap-1.5">
                  <Chip on={s.prog === 'levels'} onClick={() => updateSettings({ prog: 'levels' })}>
                    Levels (step by step)
                  </Chip>
                  <Chip on={s.prog === 'free'} onClick={() => updateSettings({ prog: 'free' })}>
                    Free choice
                  </Chip>
                </div>
              </Field>
              {s.prog === 'free' && (
                <Field label="Which tables (tap to toggle)">
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from({ length: s.max }, (_, i) => i + 1).map((n) => {
                      const on = s.tsel.includes(n);
                      return (
                        <Chip
                          key={n}
                          on={on}
                          className="tnum"
                          onClick={() => {
                            const sel = s.tsel.filter((x) => x <= s.max);
                            if (on) {
                              if (sel.length > 1) updateSettings({ tsel: sel.filter((x) => x !== n) });
                            } else updateSettings({ tsel: [...sel, n] });
                          }}
                        >
                          {n}
                        </Chip>
                      );
                    })}
                  </div>
                  <div className="mt-1 flex gap-1.5">
                    <Chip on={false} onClick={() => updateSettings({ tsel: Array.from({ length: s.max }, (_, i) => i + 1), weakOnly: false })}>
                      All
                    </Chip>
                    <Chip on={false} onClick={() => updateSettings({ tsel: [1] })}>
                      None
                    </Chip>
                  </div>
                </Field>
              )}
              <Toggle checked={s.weakOnly} onChange={(weakOnly) => updateSettings({ weakOnly })} label="Only weak facts" hint="Skips facts you've mastered (at pace 3× in a row)." />
            </>
          ) : (
            <>
              <div className="flex flex-wrap gap-x-6 gap-y-4">
                <Field label="Operations">
                  <div className="flex gap-1.5">
                    {OPS.map((op) => {
                      const on = s.chainOps.includes(op);
                      return (
                        <Chip
                          key={op}
                          on={on}
                          className="w-11 text-base"
                          label={TYPE_NAMES[op]}
                          onClick={() => {
                            if (on && s.chainOps.length === 1) return;
                            updateSettings({ chainOps: on ? s.chainOps.filter((x) => x !== op) : OPS.filter((o) => o === op || s.chainOps.includes(o)) });
                          }}
                        >
                          {op}
                        </Chip>
                      );
                    })}
                  </div>
                </Field>
                <Field label="How many numbers">
                  <div className="flex gap-1.5">
                    {[2, 3, 4, 5, 6].map((n) => (
                      <Chip key={n} on={s.chainCount === n} className="tnum" onClick={() => updateSettings({ chainCount: n })}>
                        {n}
                      </Chip>
                    ))}
                  </div>
                </Field>
                <Field label="Numbers up to">
                  <Select label="Numbers up to" value={s.chainMax} options={[9, 20, 50, 100, 1000]} onChange={(chainMax) => updateSettings({ chainMax })} />
                </Field>
              </div>
              <div className="space-y-1">
                <Toggle checked={s.chainAuto} onChange={(chainAuto) => updateSettings({ chainAuto })} label="Auto level-up" hint="Adds a number after 10 correct in a row (up to 6)." />
                <Toggle checked={s.chainNoNeg} onChange={(chainNoNeg) => updateSettings({ chainNoNeg })} label="No negative answers" />
              </div>
              <p className="text-xs text-muted">× numbers are kept in 2–12 so chains stay doable in your head. Normal order of operations applies (× before + and −).</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
