import { openDB, type IDBPDatabase } from 'idb';
import type { AnswerEvent, Session } from '@qat/shared';

/**
 * Local persistence (IndexedDB). Everything works without an account or a network.
 * Falls back to memory if IndexedDB is unavailable (some private-browsing modes).
 */
export type StoredEvent = AnswerEvent & { _synced: 0 | 1 };

interface Backend {
  putEvent(e: StoredEvent): Promise<void>;
  putEvents(es: StoredEvent[]): Promise<void>;
  allEvents(): Promise<StoredEvent[]>;
  unsyncedEvents(limit: number): Promise<StoredEvent[]>;
  markSynced(ids: string[]): Promise<void>;
  eventsForSession(id: string): Promise<StoredEvent[]>;
  putSession(s: Session): Promise<void>;
  putSessions(s: Session[]): Promise<void>;
  allSessions(): Promise<Session[]>;
  getKv<T>(key: string): Promise<T | undefined>;
  setKv(key: string, value: unknown): Promise<void>;
  clearAll(): Promise<void>;
}

function memoryBackend(): Backend {
  const events = new Map<string, StoredEvent>();
  const sessions = new Map<string, Session>();
  const kv = new Map<string, unknown>();
  return {
    async putEvent(e) { events.set(e.id, e); },
    async putEvents(es) { es.forEach((e) => events.set(e.id, e)); },
    async allEvents() { return [...events.values()]; },
    async unsyncedEvents(limit) { return [...events.values()].filter((e) => !e._synced).slice(0, limit); },
    async markSynced(ids) { ids.forEach((id) => { const e = events.get(id); if (e) e._synced = 1; }); },
    async eventsForSession(id) { return [...events.values()].filter((e) => e.sessionId === id); },
    async putSession(s) { sessions.set(s.id, s); },
    async putSessions(ss) { ss.forEach((s) => sessions.set(s.id, s)); },
    async allSessions() { return [...sessions.values()]; },
    async getKv<T>(key: string) { return kv.get(key) as T | undefined; },
    async setKv(key, value) { kv.set(key, value); },
    async clearAll() { events.clear(); sessions.clear(); kv.clear(); },
  };
}

function idbBackend(db: IDBPDatabase): Backend {
  return {
    async putEvent(e) { await db.put('events', e); },
    async putEvents(es) {
      const tx = db.transaction('events', 'readwrite');
      await Promise.all([...es.map((e) => tx.store.put(e)), tx.done]);
    },
    allEvents: () => db.getAll('events'),
    unsyncedEvents: (limit) => db.getAllFromIndex('events', 'synced', 0, limit),
    async markSynced(ids) {
      const tx = db.transaction('events', 'readwrite');
      await Promise.all([
        ...ids.map(async (id) => {
          const e = await tx.store.get(id);
          if (e && !e._synced) await tx.store.put({ ...e, _synced: 1 });
        }),
        tx.done,
      ]);
    },
    eventsForSession: (id) => db.getAllFromIndex('events', 'session', id),
    async putSession(s) { await db.put('sessions', s); },
    async putSessions(ss) {
      const tx = db.transaction('sessions', 'readwrite');
      await Promise.all([...ss.map((s) => tx.store.put(s)), tx.done]);
    },
    allSessions: () => db.getAll('sessions'),
    getKv: (key) => db.get('kv', key),
    async setKv(key, value) { await db.put('kv', value, key); },
    async clearAll() {
      const tx = db.transaction(['events', 'sessions', 'kv'], 'readwrite');
      await Promise.all([tx.objectStore('events').clear(), tx.objectStore('sessions').clear(), tx.objectStore('kv').clear(), tx.done]);
    },
  };
}

let backend: Backend | null = null;

export async function openLocalDb(): Promise<Backend> {
  if (backend) return backend;
  try {
    const db = await openDB('quick-arithmetic', 1, {
      upgrade(d) {
        const ev = d.createObjectStore('events', { keyPath: 'id' });
        ev.createIndex('ts', 'ts');
        ev.createIndex('synced', '_synced');
        ev.createIndex('session', 'sessionId');
        d.createObjectStore('sessions', { keyPath: 'id' });
        d.createObjectStore('kv');
      },
    });
    backend = idbBackend(db);
  } catch {
    backend = memoryBackend();
  }
  return backend;
}

export function localDb(): Backend {
  if (!backend) throw new Error('local db not opened');
  return backend;
}
