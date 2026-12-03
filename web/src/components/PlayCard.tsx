import {
  classifyInput,
  describeLevel,
  fmtNum,
  isCorrectSubmission,
  isSnoozed,
  NEXT_AFTER_CORRECT_MS,
  NEXT_AFTER_WRONG_MS,
  normaliseInput,
  sessionTotals,
  toggleSign,
  WRONG_DELAY_MS,
} from '@qat/shared';
import { useEffect, useRef, useState } from 'react';
import { useLevelInfo } from '../engine/hooks';
import {
  closeOpenSession,
  declineLevelUp,
  nextQuestion,
  openSession,
  recordAnswer,
  setLevel,
  useStore,
} from '../engine/store';
import { cx, vibrate } from '../lib/util';
import { Button, Stat } from './ui';

type Feedback = { kind: 'good' | 'bad' | 'info'; text: string } | null;

function LevelUpBanner() {
  const mode = useStore((s) => s.settings.mode);
  const prog = useStore((s) => s.settings.prog);
  const answeredCount = useStore((s) => s.answeredCount);
  const declined = useStore((s) => s.declined);
  const lv = useLevelInfo();
  const info =
    mode === 'tables' && prog === 'levels' && lv.status.passed && !isSnoozed(declined[lv.op], answeredCount)
      ? { i: lv.i, last: lv.last, nextText: lv.list[lv.i + 1] ? describeLevel(lv.list[lv.i + 1]) : '' }
      : null;
  if (!info) return null;
  return (
    <div role="status" className="anim-rise mb-4 rounded-xl border border-good/50 bg-good-soft p-3 text-left text-sm">
      <div className="flex items-start gap-2">
        <span aria-hidden>{info.last ? '🏆' : '🎉'}</span>
        <p className="flex-1">
          {info.last ? (
            <>
              <b>You've finished every level</b> of this table type. Keep practising to stay sharp.
            </>
          ) : (
            <>
              <b>Level {info.i + 1} passed!</b> Everything is fast. Move on to <b>{info.nextText}</b>?
            </>
          )}
        </p>
        <button type="button" onClick={declineLevelUp} className="-mt-1 -mr-1 rounded p-1 text-muted hover:text-ink" aria-label="Dismiss">
          ✕
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {!info.last && (
          <Button variant="ready" className="py-1.5" onClick={() => setLevel(info.i + 1)}>
            Level up
          </Button>
        )}
        <Button className="py-1.5" onClick={declineLevelUp}>
          Keep practising this level
        </Button>
      </div>
    </div>
  );
}

export default function PlayCard() {
  const question = useStore((s) => s.question);
  const qid = useStore((s) => s.qid);
  const session = useStore(openSession);
  const haptics = useStore((s) => s.settings.haptics);
  const mode = useStore((s) => s.settings.mode);

  const [value, setValue] = useState('');
  const [fb, setFb] = useState<Feedback>(null);
  const [flash, setFlash] = useState<'good' | 'bad' | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const locked = useRef(false);
  const startedAt = useRef(performance.now());
  const wrongTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const nextTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const valueRef = useRef('');
  const keepFb = useRef(false);

  // new question: reset the input, start the clock
  useEffect(() => {
    clearTimeout(wrongTimer.current);
    clearTimeout(nextTimer.current);
    locked.current = false;
    valueRef.current = '';
    setValue('');
    setFlash(null);
    if (keepFb.current) keepFb.current = false;
    else setFb(null);
    startedAt.current = performance.now();
    inputRef.current?.focus({ preventScroll: true });
  }, [qid]);

  useEffect(() => () => {
    clearTimeout(wrongTimer.current);
    clearTimeout(nextTimer.current);
  }, []);

  function finish(correct: boolean, given: string | null, skipped = false) {
    if (locked.current || !question) return;
    locked.current = true;
    clearTimeout(wrongTimer.current);
    const ms = performance.now() - startedAt.current;
    const res = recordAnswer({ given, correct, skipped, ms });
    const secs = (ms / 1000).toFixed(2);
    if (correct) {
      let text = `✓ ${secs}s`;
      if (question.kind === 'tables') text += res.atPace ? ' — fast!' : ' — a bit slow, this one will come back';
      if (res.chainLevelUp) text += `  Level up → ${res.chainLevelUp} numbers!`;
      setFb({ kind: 'good', text });
      setFlash('good');
      if (haptics) vibrate(12);
      nextTimer.current = setTimeout(nextQuestion, NEXT_AFTER_CORRECT_MS);
    } else {
      setFb({ kind: 'bad', text: `${skipped ? '' : '✗ '}${question.text} = ${fmtNum(question.answer)}` });
      setFlash('bad');
      if (haptics) vibrate([30, 60, 30]);
      nextTimer.current = setTimeout(nextQuestion, NEXT_AFTER_WRONG_MS);
    }
  }

  function check(raw: string) {
    clearTimeout(wrongTimer.current);
    if (locked.current || !question) return;
    const state = classifyInput(raw, question.answer);
    if (state === 'correct') finish(true, normaliseInput(raw));
    else if (state === 'wrong')
      wrongTimer.current = setTimeout(() => finish(false, normaliseInput(valueRef.current)), WRONG_DELAY_MS);
  }

  function onInput(raw: string) {
    if (locked.current) return;
    const clean = raw.replace(/[−–]/g, '-').replace(/[^\d-]/g, '').replace(/(?!^)-/g, '');
    valueRef.current = clean;
    setValue(clean);
    check(clean);
  }

  function submitManual() {
    if (locked.current || !question) return;
    clearTimeout(wrongTimer.current);
    const r = isCorrectSubmission(valueRef.current, question.answer);
    if (r === null) return;
    finish(r, normaliseInput(valueRef.current));
  }

  function onClose() {
    clearTimeout(wrongTimer.current);
    const res = closeOpenSession();
    keepFb.current = true;
    nextQuestion();
    setFb(
      res && res.n
        ? { kind: 'info', text: `Session saved: ${res.n} answers · avg ${res.avg ? (res.avg / 1000).toFixed(2) + 's' : '–'}. A new one starts with your next answer.` }
        : null,
    );
    inputRef.current?.focus({ preventScroll: true });
  }

  const t = sessionTotals(session);
  const display = value.replace(/^-/, '−');

  return (
    <section aria-label="Practice" className="rounded-3xl border border-line bg-card px-4 pt-5 pb-4 text-center shadow-[0_1px_0_rgba(0,0,0,0.02)] sm:px-6">
      <LevelUpBanner />
      <div
        key={qid}
        className="anim-rise tnum min-h-[1.25em] text-[clamp(2.5rem,11vw,4.25rem)] leading-tight font-bold tracking-tight break-words"
        aria-live="polite"
      >
        {question ? `${question.text} =` : 'All mastered! 🎉'}
      </div>
      {!question && <p className="mt-1 text-sm text-muted">Turn off “Only weak facts” or pick more tables.</p>}

      <div className="mt-4 flex items-center justify-center gap-2">
        <Button keepFocus className="h-14 w-12 text-xl" onClick={() => onInput(toggleSign(valueRef.current))} title="Toggle minus" aria-label="Toggle minus sign">
          ±
        </Button>
        <input
          ref={inputRef}
          value={display}
          onChange={(e) => onInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submitManual();
            }
          }}
          inputMode="numeric"
          enterKeyHint="done"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          autoFocus
          placeholder="?"
          aria-label="Your answer"
          aria-describedby="feedback"
          className={cx(
            'tnum h-14 w-40 rounded-2xl border-2 bg-bg text-center text-3xl font-semibold outline-none transition-colors placeholder:text-muted/50 focus:border-accent',
            flash === 'good' && 'anim-good border-good bg-good-soft',
            flash === 'bad' && 'anim-bad border-bad bg-bad-soft',
            !flash && 'border-line',
          )}
        />
        <Button keepFocus variant="primary" className="h-14 px-4" onClick={submitManual}>
          Check
        </Button>
      </div>

      <p
        id="feedback"
        role="status"
        className={cx(
          'mt-3 min-h-6 text-[15px] font-medium',
          fb?.kind === 'good' && 'text-good-ink',
          fb?.kind === 'bad' && 'text-bad',
          fb?.kind === 'info' && 'text-muted',
        )}
      >
        {fb?.text}
      </p>

      <div className="mt-2 flex justify-center gap-1">
        <Button keepFocus variant="ghost" className="text-xs" onClick={() => finish(false, null, true)}>
          Skip / show answer
        </Button>
        <Button keepFocus variant="ghost" className="text-xs" onClick={onClose} disabled={!session}>
          Close session
        </Button>
      </div>

      <div className="mt-3 grid grid-cols-4 gap-2" aria-label="This session">
        <Stat value={t.c} label="correct" />
        <Stat value={t.acc == null ? '–' : `${Math.round(t.acc * 100)}%`} label="accuracy" />
        <Stat value={session?.streak ?? 0} label={<>streak · best {session?.best ?? 0}</>} />
        <Stat value={t.avg == null ? '–' : `${(t.avg / 1000).toFixed(2)}s`} label="avg time" />
      </div>
      <span className="sr-only">Mode: {mode}</span>
    </section>
  );
}
