import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { Db } from '../src/db';
import { loadEnv } from '../src/env';
import { eventSchema, sessionSchema, syncSchema } from '../src/schemas';
import { entriesChangedSince, mergeIncoming } from '../src/sync';

const env = loadEnv({ DATABASE_URL: 'postgres://x', CORS_ORIGIN: 'https://trainer.example', NODE_ENV: 'test' });
// Routes exercised here fail before touching the database.
const fakeDb = {} as Db;

describe('http', () => {
  it('rejects state-changing requests from other origins', async () => {
    const app = await buildApp(env, fakeDb);
    const res = await app.inject({ method: 'POST', url: '/v1/sync', headers: { origin: 'https://evil.example' }, payload: {} });
    expect(res.statusCode).toBe(403);
  });
  it('requires a session cookie for sync', async () => {
    const app = await buildApp(env, fakeDb);
    const res = await app.inject({ method: 'POST', url: '/v1/sync', headers: { origin: 'https://trainer.example' }, payload: {} });
    expect(res.statusCode).toBe(401);
  });
  it('sends CORS headers with credentials for the allowed origin', async () => {
    const app = await buildApp(env, fakeDb);
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/v1/sync',
      headers: { origin: 'https://trainer.example', 'access-control-request-method': 'POST' },
    });
    expect(res.headers['access-control-allow-origin']).toBe('https://trainer.example');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });
  it('validates registration input', async () => {
    const app = await buildApp(env, fakeDb);
    const res = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      headers: { origin: 'https://trainer.example' },
      payload: { email: 'not-an-email', password: 'short' },
    });
    expect(res.statusCode).toBe(400);
  });
  it('parses text/plain bodies as JSON (keepalive uploads)', async () => {
    const app = await buildApp(env, fakeDb);
    const res = await app.inject({
      method: 'POST',
      url: '/v1/sync/push',
      headers: { origin: 'https://trainer.example', 'content-type': 'text/plain' },
      payload: '{"events":[]}',
    });
    expect(res.statusCode).toBe(401); // parsed fine, then blocked by auth
  });
  it('rate-limits login attempts', async () => {
    const app = await buildApp(env, fakeDb);
    let last = 0;
    for (let i = 0; i < 11; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        headers: { origin: 'https://trainer.example' },
        payload: { email: 'bad', password: 'x' },
      });
      last = res.statusCode;
    }
    expect(last).toBe(429);
  });
});

describe('schemas', () => {
  it('accepts a real event and session', () => {
    expect(
      eventSchema.parse({
        id: '3b241101-e2bb-4255-8caf-4136c566a962',
        sessionId: 's1',
        ts: Date.now(),
        mode: 'tables',
        op: '×',
        a: 7,
        b: 8,
        expression: null,
        numbersCount: null,
        correctAnswer: 56,
        givenAnswer: '54',
        correct: false,
        skipped: false,
        ms: 1234.5,
        msCapped: 1234.5,
        atPace: false,
        paceAtTime: 1100,
        fastLimitAtTime: 1320,
        level: 4,
        device: 'mobile',
      }).op,
    ).toBe('×');
    expect(
      sessionSchema.parse({
        id: 'x',
        start: 1,
        end: null,
        lastAnswerAt: 2,
        closed: false,
        stats: { chain: { n: 1, c: 1, t: 900, fast: 1 } },
        streak: 1,
        best: 1,
        levels: { '+': 3, '×': null },
      }).id,
    ).toBe('x');
  });
  it('defaults an empty sync body', () => {
    expect(syncSchema.parse({})).toMatchObject({ events: [], sessions: [], eventCursor: 0 });
  });
});

describe('server state merge', () => {
  it('stamps winning entries and returns only changed ones', () => {
    const stored = { a: { updatedAt: 5, v: 1, _s: 100 }, b: { updatedAt: 5, v: 1, _s: 100 } };
    const { doc, changed } = mergeIncoming(stored, { a: { updatedAt: 6, v: 2 }, b: { updatedAt: 4, v: 0 } }, 200);
    expect(changed).toBe(true);
    expect(doc.a).toEqual({ updatedAt: 6, v: 2, _s: 200 });
    expect(doc.b.v).toBe(1);
    expect(Object.keys(entriesChangedSince(doc, 150))).toEqual(['a']);
  });
});
