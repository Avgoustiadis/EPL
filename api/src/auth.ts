import { hash, verify } from '@node-rs/argon2';
import { and, eq, gt, sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { createHash, randomBytes } from 'node:crypto';
import type { Db } from './db';
import { authSessions, users } from './db/schema';
import type { Env } from './env';

export const COOKIE_NAME = 'qat_session';
const SESSION_DAYS = 180;
const DAY_MS = 86_400_000;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export const hashPassword = (pw: string) => hash(pw, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
export const verifyPassword = (h: string, pw: string) => verify(h, pw).catch(() => false);
// used to keep login timing similar whether or not the email exists
let dummyHash: Promise<string> | null = null;
export const dummyVerify = async (pw: string) => {
  dummyHash ??= hashPassword('not-a-real-password-just-timing');
  await verifyPassword(await dummyHash, pw);
  return false;
};

export function cookieOptions(env: Env, maxAgeSec: number) {
  return {
    httpOnly: true,
    secure: env.isProd,
    sameSite: 'lax' as const,
    domain: env.COOKIE_DOMAIN,
    path: '/',
    signed: true,
    maxAge: maxAgeSec,
  };
}

export async function startSession(db: Db, env: Env, reply: FastifyReply, userId: string) {
  const token = randomBytes(32).toString('base64url');
  await db.insert(authSessions).values({
    tokenHash: sha256(token),
    userId,
    expiresAt: new Date(Date.now() + SESSION_DAYS * DAY_MS),
  });
  reply.setCookie(COOKIE_NAME, token, cookieOptions(env, SESSION_DAYS * 86400));
}

function readToken(req: FastifyRequest): string | null {
  const raw = req.cookies[COOKIE_NAME];
  if (!raw) return null;
  const r = req.unsignCookie(raw);
  return r.valid && r.value ? r.value : null;
}

export async function endSession(db: Db, env: Env, req: FastifyRequest, reply: FastifyReply) {
  const token = readToken(req);
  if (token) await db.delete(authSessions).where(eq(authSessions.tokenHash, sha256(token)));
  reply.clearCookie(COOKIE_NAME, { ...cookieOptions(env, 0), maxAge: undefined });
}

export interface AuthedUser {
  id: string;
  email: string;
  createdAt: Date;
}

/** Resolves the signed-in user from the cookie, renewing long-lived sessions when half-expired. */
export async function currentUser(db: Db, env: Env, req: FastifyRequest, reply: FastifyReply): Promise<AuthedUser | null> {
  const token = readToken(req);
  if (!token) return null;
  const tokenHash = sha256(token);
  const rows = await db
    .select({ id: users.id, email: users.email, createdAt: users.createdAt, expiresAt: authSessions.expiresAt })
    .from(authSessions)
    .innerJoin(users, eq(users.id, authSessions.userId))
    .where(and(eq(authSessions.tokenHash, tokenHash), gt(authSessions.expiresAt, sql`now()`)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  if (row.expiresAt.getTime() - Date.now() < (SESSION_DAYS / 2) * DAY_MS) {
    await db
      .update(authSessions)
      .set({ expiresAt: new Date(Date.now() + SESSION_DAYS * DAY_MS) })
      .where(eq(authSessions.tokenHash, tokenHash));
    reply.setCookie(COOKIE_NAME, token, cookieOptions(env, SESSION_DAYS * 86400));
  }
  return { id: row.id, email: row.email, createdAt: row.createdAt };
}
