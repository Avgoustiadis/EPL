// ---------- Core vocabulary ----------

/** Table types. The real unicode minus/times signs are used everywhere (keys, events, display). */
export type Op = '+' | '−' | '×';
export const OPS: Op[] = ['+', '−', '×'];
export type ChainOp = Op;
/** Session / stats bucket: one per table type plus chains. */
export type TypeKey = Op | 'chain';
export const TYPE_KEYS: TypeKey[] = ['+', '−', '×', 'chain'];
export const TYPE_NAMES: Record<TypeKey, string> = {
  '+': 'Addition',
  '−': 'Subtraction',
  '×': 'Multiplication',
  chain: 'Chains',
};
export type Mode = 'tables' | 'chain';
export type Device = 'mobile' | 'desktop';

// ---------- Per-fact memory ----------

/** 0 = missed, 1 = correct but slow, 2 = correct at pace */
export type LastResult = 0 | 1 | 2;

export interface MasteryEntry {
  seen: number;
  streak: number;
  last: LastResult;
  /** smoothed time in ms */
  t?: number;
  /** mistake score */
  errs?: number;
  updatedAt: number;
  /** tombstone written by "Clear progress" so the clear syncs */
  deleted?: boolean;
}
/** key = `${op}|${a}|${b}` e.g. "×|7|8" */
export type MasteryDoc = Record<string, MasteryEntry>;

export interface PaceEntry {
  /** last ≤ 40 correct (capped) times, oldest first */
  times: number[];
  updatedAt: number;
}
export type PaceDoc = Partial<Record<Op, PaceEntry>>;

export interface LevelEntry {
  /** 0-based index into levelList(max) */
  idx: number;
  updatedAt: number;
}
export type LevelsDoc = Partial<Record<Op, LevelEntry>>;

export type ThemePref = 'system' | 'light' | 'dark';

export interface Settings {
  mode: Mode;
  op: Op;
  max: number; // 10 | 12 | 15 | 20
  prog: 'levels' | 'free';
  tsel: number[];
  weakOnly: boolean;
  chainOps: Op[];
  chainCount: number; // 2..6
  chainMax: number; // 9 | 20 | 50 | 100 | 1000
  chainAuto: boolean;
  chainNoNeg: boolean;
  theme: ThemePref;
  haptics: boolean;
}
export interface SettingsEntry extends Settings {
  updatedAt: number;
}
export type SettingsDoc = { settings?: SettingsEntry };

export const DEFAULT_SETTINGS: Settings = {
  mode: 'tables',
  op: '+',
  max: 12,
  prog: 'levels',
  tsel: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  weakOnly: false,
  chainOps: ['+', '−'],
  chainCount: 2,
  chainMax: 20,
  chainAuto: true,
  chainNoNeg: true,
  theme: 'system',
  haptics: false,
};

/** All state documents. Every doc is a map of entries that each carry `updatedAt` (merged per entry, LWW). */
export interface StateDocs {
  mastery: MasteryDoc;
  pace: PaceDoc;
  levels: LevelsDoc;
  settings: SettingsDoc;
}
export type DocName = keyof StateDocs;
export const DOC_NAMES: DocName[] = ['mastery', 'pace', 'levels', 'settings'];

// ---------- Sessions ----------

export interface TypeStats {
  /** answers */
  n: number;
  /** correct */
  c: number;
  /** sum of correct times, each capped at 10 s (ms) */
  t: number;
  /** correct answers at pace */
  fast: number;
}

export interface Session {
  id: string;
  start: number;
  /** set when closed: time of the last answer */
  end: number | null;
  lastAnswerAt: number;
  closed: boolean;
  stats: Partial<Record<TypeKey, TypeStats>>;
  /** current answer streak within the session */
  streak: number;
  best: number;
  /** 1-based level reached per table type (null = free choice) */
  levels: Partial<Record<Op, number | null>>;
  device?: Device;
  /** imported from the prototype: aggregate stats only, no per-answer events */
  imported?: boolean;
}

// ---------- Answer events ----------

export interface AnswerEvent {
  id: string;
  userId?: string | null;
  sessionId: string;
  ts: number;
  mode: Mode;
  op: Op | null;
  a: number | null;
  b: number | null;
  expression: string | null;
  numbersCount: number | null;
  correctAnswer: number;
  /** what was typed (normalised, ascii minus); null when skipped */
  givenAnswer: string | null;
  correct: boolean;
  skipped: boolean;
  ms: number;
  msCapped: number;
  atPace: boolean;
  paceAtTime: number | null;
  fastLimitAtTime: number | null;
  level: number | null;
  device: Device;
}

// ---------- Sync API ----------

export interface SyncRequest {
  events: AnswerEvent[];
  sessions: Session[];
  state: Partial<StateDocs>;
  /** last event seq the client has pulled */
  eventCursor: number;
  /** server time (ms) of the last sessions pull */
  sessionsSince: number;
  /** server time (ms) of the last state pull */
  stateSince: number;
}
export interface SyncResponse {
  events: AnswerEvent[];
  eventCursor: number;
  /** more events are waiting: call again */
  more: boolean;
  sessions: Session[];
  state: Partial<StateDocs>;
  serverTime: number;
}
export interface PublicUser {
  id: string;
  email: string;
  createdAt: string;
}

/** Shape of the prototype's "Copy my data" blob. */
export interface PrototypeExport {
  version: 1;
  exportedAt?: string;
  mastery?: Record<string, { streak?: number; last?: number; seen?: number; t?: number; errs?: number }>;
  pace?: Record<string, number[]>;
  levels?: Record<string, number>;
  prog?: 'levels' | 'free';
  tsel?: number[] | null;
  sessions?: Array<{
    id: string;
    start: number;
    last: number;
    end?: number;
    closed?: boolean;
    stats?: Record<string, { n: number; c: number; t: number; fast: number }>;
    streak?: number;
    best?: number;
    levels?: Record<string, number | null>;
  }>;
}
