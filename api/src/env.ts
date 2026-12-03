export interface Env {
  DATABASE_URL: string;
  SESSION_SECRET: string;
  CORS_ORIGIN: string[];
  COOKIE_DOMAIN: string | undefined;
  PORT: number;
  HOST: string;
  isProd: boolean;
  logLevel: string;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const isProd = source.NODE_ENV === 'production';
  const DATABASE_URL = source.DATABASE_URL;
  if (!DATABASE_URL) throw new Error('DATABASE_URL is required');
  const SESSION_SECRET = source.SESSION_SECRET ?? (isProd ? '' : 'dev-secret-dev-secret-dev-secret-0000');
  if (SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
  const CORS_ORIGIN = (source.CORS_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
  return {
    DATABASE_URL,
    SESSION_SECRET,
    CORS_ORIGIN,
    COOKIE_DOMAIN: source.COOKIE_DOMAIN || undefined,
    PORT: Number(source.PORT ?? 3000),
    HOST: source.HOST ?? '0.0.0.0',
    isProd,
    logLevel: source.LOG_LEVEL ?? (source.NODE_ENV === 'test' ? 'silent' : isProd ? 'info' : 'debug'),
  };
}
