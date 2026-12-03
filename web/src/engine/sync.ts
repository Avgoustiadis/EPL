import { entriesSince, type PublicUser, type Session, type StateDocs, type SyncRequest } from '@qat/shared';
import { accountsEnabled, api, ApiError } from '../lib/api';
import { localDb } from '../lib/db';
import {
  applyRemote,
  docs,
  getState,
  meta,
  outbox,
  requestSync,
  resetLocal,
  saveMeta,
  setState,
  setSyncRequester,
} from './store';

/**
 * Background sync. Never blocks answering: every write goes to IndexedDB first,
 * and this module uploads/pulls in the background when signed in.
 */

const INTERVAL_MS = 4000;
const PULL_EVERY_MS = 30_000;
const OVERLAP_MS = 5000; // re-pull a little to cover clock/commit races (merges are idempotent)
const BATCH = 500;

let running = false;
let dirty = false;
let lastPullAt = 0;

function setSync(status: ReturnType<typeof getState>['sync']['status'], error: string | null = null) {
  setState((s) => ({ sync: { ...s.sync, status, error, lastSyncAt: status === 'idle' ? Date.now() : s.sync.lastSyncAt } }));
}

function changedState(since: number): Partial<StateDocs> {
  const d = docs();
  const out: Partial<StateDocs> = {};
  for (const name of ['mastery', 'pace', 'levels', 'settings'] as const) {
    const part = entriesSince(d[name] as Record<string, { updatedAt: number }>, since);
    if (Object.keys(part).length) (out as Record<string, unknown>)[name] = part;
  }
  return out;
}

function dirtySessions(): Session[] {
  const byId = new Map(getState().sessions.map((s) => [s.id, s]));
  return meta.dirtySessions.map((id) => byId.get(id)).filter((s): s is Session => !!s);
}

function stripLocal<T extends { _synced?: unknown }>(e: T) {
  const { _synced: _x, ...rest } = e;
  return rest;
}

export async function syncNow(): Promise<void> {
  if (!accountsEnabled || !getState().user || running) return;
  if (!navigator.onLine) return setSync('offline');
  running = true;
  dirty = false;
  setSync('syncing');
  try {
    for (let round = 0; round < 50; round++) {
      const events = [...outbox.values()].slice(0, BATCH).map(stripLocal);
      const sessions = dirtySessions().slice(0, BATCH);
      const mark = Date.now();
      const req: SyncRequest = {
        events,
        sessions,
        state: changedState(meta.lastStatePush),
        eventCursor: meta.eventCursor,
        sessionsSince: meta.sessionsSince,
        stateSince: meta.stateSince,
      };
      const res = await api.sync(req);

      if (events.length) {
        events.forEach((e) => outbox.delete(e.id));
        await localDb().markSynced(events.map((e) => e.id));
      }
      // only clear sessions that haven't changed again while the request was in flight
      const now = new Map(getState().sessions.map((s) => [s.id, s]));
      const stillDirty = meta.dirtySessions.filter((id) => {
        const sent = sessions.find((s) => s.id === id);
        return !sent || now.get(id) !== sent;
      });
      await applyRemote(res);
      saveMeta({
        dirtySessions: stillDirty,
        lastStatePush: mark,
        eventCursor: res.eventCursor,
        sessionsSince: Math.max(0, res.serverTime - OVERLAP_MS),
        stateSince: Math.max(0, res.serverTime - OVERLAP_MS),
      });
      lastPullAt = Date.now();
      if (!res.more && outbox.size === 0 && stillDirty.length === 0) break;
      if (!res.more && events.length === 0 && sessions.length === 0) break;
    }
    setSync('idle');
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      // signed out elsewhere (or session expired): keep local data, become a guest again
      setState({ user: null });
      await localDb().setKv('user', null);
      setSync('guest');
    } else if (err instanceof ApiError && err.status === 0) setSync('offline');
    else setSync('error', err instanceof Error ? err.message : 'Sync failed');
    dirty = true;
  } finally {
    running = false;
  }
}

/** Synchronous best-effort upload for pagehide / tab hidden. */
function flushKeepalive() {
  if (!accountsEnabled || !getState().user) return;
  const events = [...outbox.values()].slice(0, 100).map(stripLocal);
  const sessions = dirtySessions().slice(0, 50);
  const state = changedState(meta.lastStatePush);
  if (!events.length && !sessions.length && !Object.keys(state).length) return;
  const req: SyncRequest = { events, sessions, state, eventCursor: 0, sessionsSince: 0, stateSince: 0 };
  if (!api.pushKeepalive(req)) api.pushKeepalive({ ...req, state: {}, events: events.slice(0, 40) });
  // nothing is marked synced: the next regular sync re-sends idempotently
}

export function startSync() {
  if (!accountsEnabled) {
    setSync('off');
    return;
  }
  setSyncRequester((urgent) => {
    dirty = true;
    if (urgent && document.visibilityState === 'hidden') flushKeepalive();
  });
  setSync(getState().user ? 'idle' : 'guest');

  // pull a little history again on each start (covers rare out-of-order commits)
  saveMeta({ eventCursor: Math.max(0, meta.eventCursor - 500) });

  // confirm a cached login is still valid, without blocking anything
  if (getState().user)
    void api
    .me()
    .then(async (user) => {
      await setUser(user, false);
      void syncNow();
    })
    .catch(async (err) => {
      if (err instanceof ApiError && err.status === 401 && getState().user) {
        setState({ user: null });
        await localDb().setKv('user', null);
        setSync('guest');
      }
    });

  setInterval(() => {
    if (!getState().user) return;
    if (dirty || Date.now() - lastPullAt > PULL_EVERY_MS) void syncNow();
  }, INTERVAL_MS);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushKeepalive();
    else void syncNow();
  });
  window.addEventListener('pagehide', flushKeepalive);
  window.addEventListener('online', () => void syncNow());
  window.addEventListener('offline', () => getState().user && setSync('offline'));
}

async function setUser(user: PublicUser | null, fresh: boolean) {
  const prev = getState().user;
  if (fresh && prev?.id !== user?.id) {
    // new login on this device: upload everything local, pull everything remote
    saveMeta({ eventCursor: 0, sessionsSince: 0, stateSince: 0, lastStatePush: 0, dirtySessions: getState().sessions.map((s) => s.id) });
  }
  setState({ user });
  await localDb().setKv('user', user);
  setSync(user ? 'idle' : 'guest');
}

// ---------------------------------------------------------------- account actions

export async function signIn(email: string, password: string, create: boolean) {
  const user = create ? await api.register(email, password) : await api.login(email, password);
  await setUser(user, true);
  await syncNow();
}

/** Returns false if there's unsynced data and `force` wasn't set. */
export async function signOut(force = false): Promise<boolean> {
  await syncNow();
  if (!force && (outbox.size > 0 || meta.dirtySessions.length > 0)) return false;
  try {
    await api.logout();
  } catch {
    /* offline: the cookie is cleared server-side on next login anyway */
  }
  await resetLocal();
  setSync('guest');
  return true;
}

export async function deleteAccount(password: string) {
  await api.deleteAccount(password);
  await resetLocal();
  setSync('guest');
}

export async function fullResync() {
  saveMeta({ eventCursor: 0, sessionsSince: 0, stateSince: 0, lastStatePush: 0, dirtySessions: getState().sessions.map((s) => s.id) });
  requestSync();
  await syncNow();
}
