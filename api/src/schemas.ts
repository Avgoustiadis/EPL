import { z } from 'zod';

const op = z.enum(['+', '−', '×']);
const typeKey = z.enum(['+', '−', '×', 'chain']);
const int = z.number().int();
const ms = z.number().finite().min(0).max(24 * 3600 * 1000);

export const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8, 'Password must be at least 8 characters').max(200),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(200),
});

export const deleteAccountSchema = z.object({ password: z.string().min(1).max(200) });

export const eventSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().min(1).max(64),
  ts: int.positive(),
  mode: z.enum(['tables', 'chain']),
  op: op.nullable(),
  a: int.min(-1000).max(1000).nullable(),
  b: int.min(-1000).max(1000).nullable(),
  expression: z.string().max(200).nullable(),
  numbersCount: int.min(2).max(6).nullable(),
  correctAnswer: int.min(-2_000_000_000).max(2_000_000_000),
  givenAnswer: z.string().max(40).nullable(),
  correct: z.boolean(),
  skipped: z.boolean(),
  ms,
  msCapped: ms,
  atPace: z.boolean(),
  paceAtTime: ms.nullable(),
  fastLimitAtTime: ms.nullable(),
  level: int.min(0).max(200).nullable(),
  device: z.enum(['mobile', 'desktop']),
});

const typeStats = z.object({ n: int.min(0), c: int.min(0), t: z.number().min(0), fast: int.min(0) });

export const sessionSchema = z.object({
  id: z.string().min(1).max(64),
  start: int.positive(),
  end: int.nullable(),
  lastAnswerAt: int.positive(),
  closed: z.boolean(),
  stats: z.record(typeKey, typeStats),
  streak: int.min(0),
  best: int.min(0),
  levels: z.record(op, int.nullable()),
  device: z.enum(['mobile', 'desktop']).optional(),
  imported: z.boolean().optional(),
});

const stamped = z.object({ updatedAt: z.number().finite() }).passthrough();
const doc = z.record(z.string().max(40), stamped);

export const syncSchema = z.object({
  events: z.array(eventSchema).max(2000).default([]),
  sessions: z.array(sessionSchema).max(2000).default([]),
  state: z
    .object({ mastery: doc.optional(), pace: doc.optional(), levels: doc.optional(), settings: doc.optional() })
    .default({}),
  eventCursor: z.number().int().min(0).default(0),
  sessionsSince: z.number().min(0).default(0),
  stateSince: z.number().min(0).default(0),
});
export type SyncBody = z.infer<typeof syncSchema>;
