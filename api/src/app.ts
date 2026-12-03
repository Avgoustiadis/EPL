import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { eq, sql } from 'drizzle-orm';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { currentUser, dummyVerify, endSession, hashPassword, startSession, verifyPassword, type AuthedUser } from './auth';
import type { Db } from './db';
import { users } from './db/schema';
import type { Env } from './env';
import { credentialsSchema, deleteAccountSchema, loginSchema, syncSchema } from './schemas';
import { pullChanges, pushChanges } from './sync';

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthedUser;
  }
}

const publicUser = (u: AuthedUser) => ({ id: u.id, email: u.email, createdAt: u.createdAt.toISOString() });

export async function buildApp(env: Env, db: Db) {
  const app = Fastify({
    logger: env.logLevel === 'silent' ? false : { level: env.logLevel, redact: ['req.headers.cookie', 'req.body.password'] },
    trustProxy: true,
    bodyLimit: 5 * 1024 * 1024,
  });

  // Beacon/keepalive uploads are sent as text/plain (no CORS preflight); parse them as JSON.
  app.removeContentTypeParser('text/plain');
  app.addContentTypeParser('text/plain', { parseAs: 'string' }, (_req, body, done) => {
    try {
      done(null, body ? JSON.parse(body as string) : {});
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  await app.register(cors, {
    origin: env.CORS_ORIGIN,
    credentials: true,
    methods: ['GET', 'POST', 'DELETE'],
    maxAge: 86400,
  });
  await app.register(cookie, { secret: env.SESSION_SECRET });
  await app.register(rateLimit, { global: false });

  // CSRF defence in depth: SameSite=Lax cookies + reject state-changing requests from other origins.
  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
    const origin = req.headers.origin;
    if (origin && !env.CORS_ORIGIN.includes(origin.replace(/\/$/, ''))) {
      return reply.code(403).send({ error: 'Origin not allowed' });
    }
  });

  app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: err.issues[0]?.message ?? 'Invalid request' });
    }
    const status = err.statusCode ?? 500;
    if (status >= 500) req.log.error(err);
    return reply.code(status).send({ error: status >= 500 ? 'Server error' : err.message });
  });

  const requireUser = async (req: FastifyRequest, reply: FastifyReply) => {
    const u = await currentUser(db, env, req, reply);
    if (!u) return reply.code(401).send({ error: 'Not signed in' });
    req.user = u;
  };

  const authLimit = { rateLimit: { max: 10, timeWindow: '15 minutes' } };

  app.get('/health', async () => {
    await db.execute(sql`select 1`);
    return { ok: true };
  });

  app.post('/v1/auth/register', { config: authLimit }, async (req, reply) => {
    const { email, password } = credentialsSchema.parse(req.body);
    const passwordHash = await hashPassword(password);
    try {
      const [u] = await db.insert(users).values({ email, passwordHash }).returning();
      await startSession(db, env, reply, u.id);
      return publicUser(u);
    } catch (err) {
      const e = err as { code?: string; cause?: { code?: string } };
      if (e.code === '23505' || e.cause?.code === '23505')
        return reply.code(409).send({ error: 'An account with this email already exists. Try signing in.' });
      throw err;
    }
  });

  app.post('/v1/auth/login', { config: authLimit }, async (req, reply) => {
    const { email, password } = loginSchema.parse(req.body);
    const [u] = await db.select().from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
    const ok = u ? await verifyPassword(u.passwordHash, password) : await dummyVerify(password);
    if (!u || !ok) return reply.code(401).send({ error: 'Wrong email or password.' });
    await startSession(db, env, reply, u.id);
    return publicUser(u);
  });

  app.post('/v1/auth/logout', async (req, reply) => {
    await endSession(db, env, req, reply);
    return { ok: true };
  });

  app.get('/v1/auth/me', { preHandler: requireUser }, async (req) => publicUser(req.user!));

  app.delete('/v1/account', { preHandler: requireUser, config: authLimit }, async (req, reply) => {
    const { password } = deleteAccountSchema.parse(req.body ?? {});
    const [u] = await db.select().from(users).where(eq(users.id, req.user!.id)).limit(1);
    if (!u || !(await verifyPassword(u.passwordHash, password)))
      return reply.code(401).send({ error: 'Wrong password.' });
    await db.delete(users).where(eq(users.id, u.id)); // cascades to sessions, events, state, logins
    await endSession(db, env, req, reply);
    return { ok: true };
  });

  /** Push local changes and pull everything newer than the client's cursors. */
  app.post('/v1/sync', { preHandler: requireUser }, async (req) => {
    const body = syncSchema.parse(req.body ?? {});
    const now = Date.now();
    await pushChanges(db, req.user!.id, body, now);
    return pullChanges(db, req.user!.id, body, now);
  });

  /** Push only (used with fetch keepalive on pagehide). */
  app.post('/v1/sync/push', { preHandler: requireUser }, async (req, reply) => {
    const body = syncSchema.parse(req.body ?? {});
    await pushChanges(db, req.user!.id, body, Date.now());
    return reply.code(204).send();
  });

  return app;
}
