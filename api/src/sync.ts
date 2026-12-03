import { mergeSession, type AnswerEvent, type Session, type StateDocs, type SyncResponse } from '@qat/shared';
import { and, asc, eq, gt, inArray } from 'drizzle-orm';
import type { Db } from './db';
import { answerEvents, sessions, userState } from './db/schema';
import type { SyncBody } from './schemas';

const PULL_LIMIT = 2000;
const DOCS = ['mastery', 'pace', 'levels', 'settings'] as const;
type Entry = { updatedAt: number; _s?: number; [k: string]: unknown };

const r = (x: number | null) => (x == null ? null : Math.round(x));

export function eventToRow(userId: string, e: SyncBody['events'][number]) {
  return {
    id: e.id,
    userId,
    sessionId: e.sessionId,
    ts: Math.round(e.ts),
    mode: e.mode,
    op: e.op,
    a: e.a,
    b: e.b,
    expression: e.expression,
    numbersCount: e.numbersCount,
    correctAnswer: e.correctAnswer,
    givenAnswer: e.givenAnswer,
    correct: e.correct,
    skipped: e.skipped,
    ms: Math.round(e.ms),
    msCapped: Math.round(e.msCapped),
    atPace: e.atPace,
    paceAtTime: r(e.paceAtTime),
    fastLimitAtTime: r(e.fastLimitAtTime),
    level: e.level,
    device: e.device,
  };
}

export function rowToEvent(row: typeof answerEvents.$inferSelect): AnswerEvent {
  return {
    id: row.id,
    userId: row.userId,
    sessionId: row.sessionId,
    ts: row.ts,
    mode: row.mode as AnswerEvent['mode'],
    op: row.op as AnswerEvent['op'],
    a: row.a,
    b: row.b,
    expression: row.expression,
    numbersCount: row.numbersCount,
    correctAnswer: row.correctAnswer,
    givenAnswer: row.givenAnswer,
    correct: row.correct,
    skipped: row.skipped,
    ms: row.ms,
    msCapped: row.msCapped,
    atPace: row.atPace,
    paceAtTime: row.paceAtTime,
    fastLimitAtTime: row.fastLimitAtTime,
    level: row.level,
    device: row.device as AnswerEvent['device'],
  };
}

/**
 * Merge incoming entries into a stored doc (per-entry last-writer-wins).
 * Winning entries are stamped with the server time `_s` so pulls can return only what changed.
 */
export function mergeIncoming(stored: Record<string, Entry>, incoming: Record<string, Entry>, now: number) {
  const out = { ...stored };
  let changed = false;
  for (const [k, v] of Object.entries(incoming)) {
    const cur = out[k];
    if (!cur || v.updatedAt > cur.updatedAt) {
      out[k] = { ...v, _s: now };
      changed = true;
    }
  }
  return { doc: out, changed };
}

export function entriesChangedSince(doc: Record<string, Entry>, since: number) {
  const out: Record<string, Entry> = {};
  for (const [k, v] of Object.entries(doc)) if ((v._s ?? 0) > since) out[k] = v;
  return out;
}

export async function pushChanges(db: Db, userId: string, body: SyncBody, now: number) {
  await db.transaction(async (tx) => {
    if (body.events.length)
      await tx
        .insert(answerEvents)
        .values(body.events.map((e) => eventToRow(userId, e)))
        .onConflictDoNothing({ target: answerEvents.id });

    if (body.sessions.length) {
      const ids = [...new Set(body.sessions.map((s) => s.id))];
      const existing = await tx
        .select()
        .from(sessions)
        .where(and(eq(sessions.userId, userId), inArray(sessions.id, ids)))
        .for('update');
      const byId = new Map(existing.map((row) => [row.id, row.data as Session]));
      for (const incoming of body.sessions as Session[]) {
        const cur = byId.get(incoming.id);
        const merged = mergeSession(cur, incoming);
        if (cur && cur.lastAnswerAt === merged.lastAnswerAt && cur.closed === merged.closed && cur.end === merged.end) continue;
        byId.set(incoming.id, merged);
        await tx
          .insert(sessions)
          .values({ userId, id: merged.id, start: merged.start, lastAnswerAt: merged.lastAnswerAt, closed: merged.closed, data: merged, serverUpdatedAt: now })
          .onConflictDoUpdate({
            target: [sessions.userId, sessions.id],
            set: { start: merged.start, lastAnswerAt: merged.lastAnswerAt, closed: merged.closed, data: merged, serverUpdatedAt: now },
          });
      }
    }

    for (const name of DOCS) {
      const incoming = body.state[name] as Record<string, Entry> | undefined;
      if (!incoming || !Object.keys(incoming).length) continue;
      const [row] = await tx
        .select()
        .from(userState)
        .where(and(eq(userState.userId, userId), eq(userState.doc, name)))
        .for('update');
      const { doc, changed } = mergeIncoming((row?.data as Record<string, Entry>) ?? {}, incoming, now);
      if (!changed) continue;
      await tx
        .insert(userState)
        .values({ userId, doc: name, data: doc, updatedAt: now })
        .onConflictDoUpdate({ target: [userState.userId, userState.doc], set: { data: doc, updatedAt: now } });
    }
  });
}

export async function pullChanges(db: Db, userId: string, body: SyncBody, now: number): Promise<SyncResponse> {
  const evRows = await db
    .select()
    .from(answerEvents)
    .where(and(eq(answerEvents.userId, userId), gt(answerEvents.seq, body.eventCursor)))
    .orderBy(asc(answerEvents.seq))
    .limit(PULL_LIMIT + 1);
  const more = evRows.length > PULL_LIMIT;
  const evPage = more ? evRows.slice(0, PULL_LIMIT) : evRows;

  const sessRows = await db
    .select({ data: sessions.data })
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.serverUpdatedAt, body.sessionsSince)));

  const stateRows = await db
    .select()
    .from(userState)
    .where(and(eq(userState.userId, userId), gt(userState.updatedAt, body.stateSince)));
  const state: Partial<StateDocs> = {};
  for (const row of stateRows) {
    const changed = entriesChangedSince(row.data as Record<string, Entry>, body.stateSince);
    if (Object.keys(changed).length) (state as Record<string, unknown>)[row.doc] = changed;
  }

  return {
    events: evPage.map(rowToEvent),
    eventCursor: evPage.length ? evPage[evPage.length - 1].seq : body.eventCursor,
    more,
    sessions: sessRows.map((r) => r.data as Session),
    state,
    serverTime: now,
  };
}
