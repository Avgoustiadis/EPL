import { fmtSec, sessionTotals, TYPE_NAMES } from '@qat/shared';
import MasteryGrid from '../components/MasteryGrid';
import PlayCard from '../components/PlayCard';
import PracticeSettings from '../components/PracticeSettings';
import { Button, Card, Delta } from '../components/ui';
import { useLevelInfo } from '../engine/hooks';
import { closeOpenSession, currentTypeKey, openSession, setLevel, useStore } from '../engine/store';
import { linkProps } from '../lib/router';
import { timeFmt } from '../lib/util';

function LevelCard() {
  const lv = useLevelInfo();
  const pct = lv.status.total ? (100 * lv.status.ready) / lv.status.total : 0;
  return (
    <Card>
      <div className="flex items-center gap-3">
        <Button className="h-9 w-9 !p-0" onClick={() => setLevel(lv.i - 1)} disabled={lv.i === 0} aria-label="Previous level" title="Previous level">
          ◀
        </Button>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">
            Level {lv.i + 1} of {lv.count}: {lv.name}
          </div>
          <div className="text-[13px] text-muted">
            <span className="tnum">
              {lv.status.ready}/{lv.status.total}
            </span>{' '}
            facts fast enough to level up{lv.set[0] < 0 && ' · use ± for minus'}
          </div>
        </div>
        <Button
          className="h-9 w-9 !p-0"
          variant={lv.status.passed && !lv.last ? 'ready' : 'default'}
          onClick={() => setLevel(lv.i + 1)}
          disabled={lv.last}
          aria-label={lv.status.passed ? 'Next level (level up available)' : 'Next level'}
          title={lv.status.passed ? 'Level up available' : 'Next level'}
        >
          ▶
        </Button>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-card-2" role="progressbar" aria-valuemin={0} aria-valuemax={lv.status.total} aria-valuenow={lv.status.ready} aria-label="Level progress">
        <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
    </Card>
  );
}

function SessionCard() {
  const sessions = useStore((s) => s.sessions);
  const open = useStore(openSession);
  const type = useStore(currentTypeKey);
  const cur = open ? sessionTotals(open, type) : null;
  const prev = [...sessions].reverse().find((s) => s.id !== open?.id && (s.stats[type]?.c ?? 0) > 0);
  const pt = prev ? sessionTotals(prev, type) : null;
  const delta = cur?.avg && pt?.avg ? (cur.avg - pt.avg) / pt.avg : null;
  const all = open ? sessionTotals(open) : null;

  return (
    <Card
      title="Session"
      action={
        <div className="flex gap-1">
          <Button variant="ghost" onClick={() => closeOpenSession()} disabled={!open}>
            Close<span className="hidden sm:inline">&nbsp;session</span>
          </Button>
          <a {...linkProps('/progress')} className="rounded-xl px-3 py-2 text-sm font-medium whitespace-nowrap text-accent hover:bg-accent-soft">
            History →
          </a>
        </div>
      }
    >
      {open && all && all.n > 0 ? (
        <p className="text-sm">
          <b>Since {timeFmt(open.start)}</b>: {all.n} answers · {Math.round((all.acc ?? 0) * 100)}% right
          {cur && cur.c > 0 && (
            <>
              {' '}
              · {TYPE_NAMES[type]} avg <b className="tnum">{fmtSec(cur.avg)}</b>
            </>
          )}
          {delta != null && (
            <>
              {' '}
              · <Delta value={delta} suffix=" vs last time" />
            </>
          )}
        </p>
      ) : (
        <p className="text-sm text-muted">No session open — it starts with your next answer, and ends when you close it, leave the page, or after 30 minutes away.</p>
      )}
    </Card>
  );
}

export default function Practice() {
  const mode = useStore((s) => s.settings.mode);
  const prog = useStore((s) => s.settings.prog);
  return (
    <div className="mx-auto max-w-2xl">
      <PracticeSettings />
      <PlayCard />
      <div className="mt-4 space-y-4">
        {mode === 'tables' && prog === 'levels' && <LevelCard />}
        <SessionCard />
        {mode === 'tables' && <MasteryGrid />}
      </div>
    </div>
  );
}
