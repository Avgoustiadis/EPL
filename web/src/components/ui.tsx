import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cx } from '../lib/util';

export function Card({ children, className, title, action, id }: { children: ReactNode; className?: string; title?: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <section id={id} className={cx('rounded-2xl border border-line bg-card p-4 sm:p-5', className)}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {title && <h2 className="text-[15px] font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Chip({ on, onClick, children, className, label }: { on: boolean; onClick: () => void; children: ReactNode; className?: string; label?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      onClick={onClick}
      className={cx(
        'min-w-10 rounded-lg border px-3 py-1.5 text-sm transition-colors',
        on ? 'border-accent bg-accent-soft font-semibold text-accent' : 'border-line text-ink hover:bg-card-2',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange, size = 'md', label }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; size?: 'sm' | 'md'; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl bg-card-2 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'rounded-lg font-medium transition-colors',
            size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-sm',
            value === o.value ? 'bg-card text-ink shadow-sm' : 'text-muted hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Button({ children, onClick, variant = 'default', className, disabled, type = 'button', keepFocus, title, ...rest }: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'default' | 'primary' | 'ghost' | 'danger' | 'ready';
  className?: string;
  disabled?: boolean;
  type?: 'button' | 'submit';
  /** don't steal focus from the answer box (keeps the phone keyboard open) */
  keepFocus?: boolean;
  title?: string;
  'aria-label'?: string;
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      title={title}
      onPointerDown={keepFocus ? (e) => e.preventDefault() : undefined}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium transition-colors',
        variant === 'default' && 'border border-line bg-card text-ink hover:bg-card-2',
        variant === 'primary' && 'bg-accent text-accent-ink hover:opacity-90',
        variant === 'ghost' && 'text-muted hover:bg-card-2 hover:text-ink',
        variant === 'danger' && 'border border-bad/40 text-bad hover:bg-bad-soft',
        variant === 'ready' && 'bg-good text-card font-semibold',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 py-1">
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="h-5 w-9 rounded-full bg-line transition-colors peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-accent" />
        <span className="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4" />
      </span>
      <span className="text-sm">
        {label}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-semibold tracking-wider text-muted uppercase">{label}</span>
      {children}
    </div>
  );
}

export function Select<T extends string | number>({ value, options, onChange, label }: { value: T; options: T[]; onChange: (v: T) => void; label: string }) {
  return (
    <select
      aria-label={label}
      value={String(value)}
      onChange={(e) => onChange((typeof value === 'number' ? Number(e.target.value) : e.target.value) as T)}
      className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-sm text-ink"
    >
      {options.map((o) => (
        <option key={String(o)} value={String(o)}>
          {o}
        </option>
      ))}
    </select>
  );
}

/** Two-tap confirmation button (e.g. "Clear progress"). */
export function ConfirmButton({ children, confirmText = 'Tap again to confirm', onConfirm, variant = 'default' }: { children: ReactNode; confirmText?: string; onConfirm: () => void; variant?: 'default' | 'danger' }) {
  const [armed, setArmed] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  return (
    <Button
      variant={armed ? 'danger' : variant}
      onClick={() => {
        if (armed) {
          clearTimeout(t.current);
          setArmed(false);
          onConfirm();
        } else {
          setArmed(true);
          t.current = setTimeout(() => setArmed(false), 3000);
        }
      }}
    >
      {armed ? confirmText : children}
    </Button>
  );
}

export function Stat({ value, label, sub }: { value: ReactNode; label: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-xl bg-card-2 px-2 py-2 text-center">
      <div className="tnum text-lg leading-tight font-semibold">{value}</div>
      <div className="text-[11px] text-muted">
        {label}
        {sub}
      </div>
    </div>
  );
}

export function Delta({ value, lowerIsBetter = true, suffix = '' }: { value: number | null; lowerIsBetter?: boolean; suffix?: string }) {
  if (value == null || !isFinite(value)) return null;
  const good = lowerIsBetter ? value <= 0 : value >= 0;
  const faster = value <= 0;
  return (
    <span className={cx('tnum text-xs font-medium', good ? 'text-good-ink' : 'text-bad')}>
      {faster ? '▼' : '▲'} {Math.abs(value * 100).toFixed(0)}%{suffix}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="py-8 text-center text-sm text-muted">{children}</div>;
}
