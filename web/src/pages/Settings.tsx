import { eventsToCsv, sessionsToCsv } from '@qat/shared';
import { useState, type FormEvent } from 'react';
import { Button, Card, Field, Segmented, Toggle } from '../components/ui';
import { linkProps } from '../lib/router';
import { docs, importFromPrototype, outbox, updateSettings, useStore } from '../engine/store';
import { deleteAccount, fullResync, signIn, signOut, syncNow } from '../engine/sync';
import { accountsEnabled } from '../lib/api';
import { localDb } from '../lib/db';
import { download, timeFmt } from '../lib/util';

function AuthForm() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password, mode === 'register');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm text-muted">
        You're practising as a guest — everything is saved on this device. Sign in to keep your progress across devices. What you've already practised here is uploaded and merged.
      </p>
      <Segmented
        label="Account action"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'login', label: 'Sign in' },
          { value: 'register', label: 'Create account' },
        ]}
      />
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-muted">Email</span>
        <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[16px]" />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-muted">Password{mode === 'register' && ' (at least 8 characters)'}</span>
        <input
          type="password"
          required
          minLength={mode === 'register' ? 8 : 1}
          autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[16px]"
        />
      </label>
      {error && (
        <p className="text-sm text-bad" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" disabled={busy} className="w-full py-2.5">
        {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
      </Button>
    </form>
  );
}

function Account() {
  const user = useStore((s) => s.user);
  const sync = useStore((s) => s.sync);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);

  if (!accountsEnabled)
    return (
      <Card title="Account">
        <p className="text-sm text-muted">This build runs in guest mode only (no API configured). Everything is saved on this device.</p>
      </Card>
    );
  if (!user)
    return (
      <Card title="Account">
        <AuthForm />
      </Card>
    );

  const statusText = {
    idle: `Synced${sync.lastSyncAt ? ` at ${timeFmt(sync.lastSyncAt)}` : ''}`,
    syncing: 'Syncing…',
    offline: 'Offline — changes are saved here and will sync when you are back online.',
    error: `Sync problem: ${sync.error}`,
    guest: '',
    off: '',
  }[sync.status];

  return (
    <Card title="Account">
      <p className="text-sm">
        Signed in as <b>{user.email}</b>
      </p>
      <p className="mt-1 text-sm text-muted" role="status">
        {statusText} {outbox.size > 0 && `· ${outbox.size} answers waiting to upload`}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={() => void syncNow()}>Sync now</Button>
        <Button
          variant="ghost"
          onClick={async () => {
            setMsg('Re-downloading everything…');
            await fullResync();
            setMsg('Full sync done.');
          }}
        >
          Full re-sync
        </Button>
        <Button
          onClick={async () => {
            const ok = await signOut(confirmLogout);
            if (!ok) {
              setConfirmLogout(true);
              setMsg('Some answers haven’t uploaded yet (offline?). Tap “Log out” again to log out anyway and lose them.');
            }
          }}
        >
          Log out
        </Button>
      </div>
      {msg && <p className="mt-2 text-sm text-muted">{msg}</p>}
      <p className="mt-2 text-xs text-muted">Logging out removes your data from this device; it stays safe in your account.</p>

      <div className="mt-5 border-t border-line pt-4">
        {!deleting ? (
          <Button variant="danger" onClick={() => setDeleting(true)}>
            Delete my account and data…
          </Button>
        ) : (
          <form
            className="space-y-2"
            onSubmit={async (e) => {
              e.preventDefault();
              setErr(null);
              try {
                await deleteAccount(pw);
              } catch (error) {
                setErr(error instanceof Error ? error.message : 'Failed');
              }
            }}
          >
            <p className="text-sm">
              This permanently deletes your account, every session and every answer from the server and this device. It can’t be undone. Export your data first if you want a copy.
            </p>
            <input type="password" required placeholder="Your password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} className="w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[16px]" aria-label="Password" />
            {err && <p className="text-sm text-bad" role="alert">{err}</p>}
            <div className="flex gap-2">
              <Button type="submit" variant="danger">
                Delete everything
              </Button>
              <Button variant="ghost" onClick={() => setDeleting(false)}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}

function DataSection() {
  const [text, setText] = useState('');
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const sessions = useStore((s) => s.sessions);
  const stamp = new Date().toISOString().slice(0, 10);

  return (
    <Card title="Your data">
      <div className="flex flex-wrap gap-2">
        <Button onClick={async () => download(`arithmetic-answers-${stamp}.csv`, eventsToCsv((await localDb().allEvents()).sort((a, b) => a.ts - b.ts)), 'text/csv')}>Answers (CSV)</Button>
        <Button onClick={() => download(`arithmetic-sessions-${stamp}.csv`, sessionsToCsv(sessions), 'text/csv')}>Sessions (CSV)</Button>
        <Button
          onClick={async () => {
            const events = (await localDb().allEvents()).map(({ _synced, ...e }) => e).sort((a, b) => a.ts - b.ts);
            download(`arithmetic-export-${stamp}.json`, JSON.stringify({ version: 2, exportedAt: new Date().toISOString(), state: docs(), sessions, events }, null, 1), 'application/json');
          }}
        >
          Everything (JSON)
        </Button>
      </div>

      <div className="mt-5 border-t border-line pt-4">
        <h3 className="text-sm font-semibold">Import from prototype</h3>
        <p className="mt-1 text-sm text-muted">
          In the old single-file trainer, tap <b>Copy my data</b>, then paste it here. Facts, pace, levels and sessions are merged in (sessions keep their totals; individual answers weren’t recorded there). Nothing you’ve practised here is overwritten by older data.
        </p>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          placeholder='{"version":1,"exportedAt":…}'
          aria-label="Prototype data"
          className="mt-2 w-full rounded-xl border border-line bg-bg px-3 py-2 font-mono text-xs"
        />
        <div className="mt-2 flex items-center gap-3">
          <Button
            variant="primary"
            disabled={!text.trim()}
            onClick={async () => {
              try {
                const r = await importFromPrototype(text);
                setResult({ ok: true, text: `Imported ${r.facts} facts, ${r.sessions} sessions, and pace for ${r.paceTypes} table type(s).` });
                setText('');
              } catch (err) {
                setResult({ ok: false, text: err instanceof Error ? err.message : 'Import failed' });
              }
            }}
          >
            Import
          </Button>
          {result && (
            <p className={result.ok ? 'text-sm text-good-ink' : 'text-sm text-bad'} role="status">
              {result.ok ? '✓ ' : '✗ '}
              {result.text}
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}

export default function SettingsPage() {
  const settings = useStore((s) => s.settings);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Account />
      <Card title="Preferences">
        <div className="space-y-4">
          <Field label="Theme">
            <Segmented
              label="Theme"
              value={settings.theme}
              onChange={(theme) => updateSettings({ theme })}
              options={[
                { value: 'system', label: 'System' },
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
              ]}
            />
          </Field>
          <Toggle
            checked={settings.haptics}
            onChange={(haptics) => updateSettings({ haptics })}
            label="Haptic feedback"
            hint={'vibrate' in navigator ? 'A tiny buzz on right and wrong answers.' : 'Not supported on this device (e.g. iPhone).'}
          />
        </div>
      </Card>
      <DataSection />
      <Card title="Clear progress">
        <p className="mb-3 text-sm text-muted">To reset one table type, use “Clear progress” under its mastery grid on the Practice page. This resets the facts and pace for that type; your answer history and sessions are kept.</p>
        <a {...linkProps('/')} className="text-sm font-medium text-accent">
          Go to Practice →
        </a>
      </Card>
      <p className="pb-4 text-center text-xs text-muted">Quick Arithmetic · works offline · add it to your home screen from the browser’s share menu.</p>
    </div>
  );
}
