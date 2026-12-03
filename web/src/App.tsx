import { lazy, Suspense } from 'react';
import { useStore } from './engine/store';
import { linkProps, usePath } from './lib/router';
import { cx } from './lib/util';
import Practice from './pages/Practice';

const Progress = lazy(() => import('./pages/Progress'));
const SessionDetail = lazy(() => import('./pages/SessionDetail'));
const SettingsPage = lazy(() => import('./pages/Settings'));

const NAV = [
  { path: '/', label: 'Practice', icon: 'M12 5v14M5 12h14' },
  { path: '/progress', label: 'Progress', icon: 'M4 19V10M10 19V5M16 19v-7M22 19H2' },
  { path: '/settings', label: 'Settings', icon: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4' },
];

function SyncDot() {
  const sync = useStore((s) => s.sync);
  const user = useStore((s) => s.user);
  if (sync.status === 'off') return null;
  const map = {
    guest: ['bg-line', 'Saved on this device'],
    idle: ['bg-good', 'Synced'],
    syncing: ['bg-accent animate-pulse', 'Syncing…'],
    offline: ['bg-warn', 'Offline — will sync later'],
    error: ['bg-bad', `Sync problem: ${sync.error ?? ''}`],
    off: ['', ''],
  } as const;
  const [cls, text] = map[sync.status];
  return (
    <a {...linkProps('/settings')} className="flex items-center gap-1.5 rounded-full px-2 py-1 text-xs text-muted hover:bg-card-2" title={text}>
      <span className={cx('h-2 w-2 rounded-full', cls)} aria-hidden />
      <span className="hidden sm:inline">{user ? text : 'Guest'}</span>
      <span className="sr-only">{text}</span>
    </a>
  );
}

export default function App() {
  const path = usePath();
  const ready = useStore((s) => s.ready);
  const section = path.startsWith('/progress') ? '/progress' : path.startsWith('/settings') ? '/settings' : '/';

  let page;
  if (path.startsWith('/progress/session/')) page = <SessionDetail id={decodeURIComponent(path.split('/')[3] ?? '')} />;
  else if (path.startsWith('/progress')) page = <Progress />;
  else if (path.startsWith('/settings')) page = <SettingsPage />;
  else page = <Practice />;

  return (
    <div className="min-h-dvh pb-[env(safe-area-inset-bottom)]">
      <header className="sticky top-0 z-20 border-b border-line/70 bg-bg/85 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-2 px-4 py-2">
          <a {...linkProps('/')} className="flex items-center gap-2 font-semibold" aria-label="Quick Arithmetic home">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-accent text-sm font-bold text-accent-ink" aria-hidden>
              ×
            </span>
            <span className="hidden text-[15px] sm:inline">Quick Arithmetic</span>
          </a>
          <nav className="ml-auto flex items-center gap-1" aria-label="Main">
            {NAV.map((n) => (
              <a
                key={n.path}
                {...linkProps(n.path)}
                aria-current={section === n.path ? 'page' : undefined}
                className={cx(
                  'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium',
                  section === n.path ? 'bg-card text-ink shadow-sm' : 'text-muted hover:text-ink',
                )}
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                  <path d={n.icon} />
                </svg>
                {n.label}
              </a>
            ))}
          </nav>
          <SyncDot />
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 pt-3 pb-16">
        {ready ? (
          <Suspense fallback={<div className="py-16 text-center text-sm text-muted">Loading…</div>}>{page}</Suspense>
        ) : (
          <div className="py-16 text-center text-sm text-muted">Loading…</div>
        )}
      </main>
    </div>
  );
}
