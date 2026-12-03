import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('users_email_lower_idx').on(sql`lower(${t.email})`)],
);

/** Login sessions. The cookie holds a random token; only its SHA-256 is stored. */
export const authSessions = pgTable(
  'auth_sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('auth_sessions_user_idx').on(t.userId)],
);

/** Practice sessions (client-generated ids). */
export const sessions = pgTable(
  'sessions',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    start: bigint('start', { mode: 'number' }).notNull(),
    lastAnswerAt: bigint('last_answer_at', { mode: 'number' }).notNull(),
    closed: boolean('closed').notNull().default(false),
    data: jsonb('data').notNull(),
    serverUpdatedAt: bigint('server_updated_at', { mode: 'number' }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.id] }),
    index('sessions_user_updated_idx').on(t.userId, t.serverUpdatedAt),
  ],
);

/** Append-only answer log. `seq` is the pull cursor; `id` (client UUID) makes uploads idempotent. */
export const answerEvents = pgTable(
  'answer_events',
  {
    id: uuid('id').primaryKey(),
    seq: bigserial('seq', { mode: 'number' }).notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sessionId: text('session_id').notNull(),
    ts: bigint('ts', { mode: 'number' }).notNull(),
    mode: text('mode').notNull(),
    op: text('op'),
    a: integer('a'),
    b: integer('b'),
    expression: text('expression'),
    numbersCount: smallint('numbers_count'),
    correctAnswer: integer('correct_answer').notNull(),
    givenAnswer: text('given_answer'),
    correct: boolean('correct').notNull(),
    skipped: boolean('skipped').notNull(),
    ms: integer('ms').notNull(),
    msCapped: integer('ms_capped').notNull(),
    atPace: boolean('at_pace').notNull(),
    paceAtTime: integer('pace_at_time'),
    fastLimitAtTime: integer('fast_limit_at_time'),
    level: smallint('level'),
    device: text('device').notNull(),
  },
  (t) => [
    uniqueIndex('answer_events_seq_idx').on(t.seq),
    index('answer_events_user_ts_idx').on(t.userId, t.ts),
    index('answer_events_user_fact_idx').on(t.userId, t.op, t.a, t.b),
    index('answer_events_user_seq_idx').on(t.userId, t.seq),
  ],
);

/** One JSON document per user per state doc (mastery, pace, levels, settings). */
export const userState = pgTable(
  'user_state',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    doc: text('doc').notNull(),
    data: jsonb('data').notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.doc] })],
);
