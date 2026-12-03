import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as schema from './schema';

export type Db = ReturnType<typeof createDb>['db'];

export function createDb(url: string) {
  const ssl = /sslmode=require/.test(url) ? 'require' : undefined;
  const client = postgres(url, { max: 10, ssl, onnotice: () => {} });
  const db = drizzle(client, { schema });
  return { db, client };
}

/** Finds the committed SQL migrations folder both in dev (src/) and when bundled (dist/). */
function migrationsFolder(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const p of [resolve(here, '../drizzle'), resolve(here, '../../drizzle'), resolve(process.cwd(), 'drizzle')])
    if (existsSync(resolve(p, 'meta/_journal.json'))) return p;
  throw new Error('Could not find the drizzle migrations folder');
}

/** Applies pending migrations. Safe on an empty database and on every start. */
export async function runMigrations(url: string) {
  const ssl = /sslmode=require/.test(url) ? 'require' : undefined;
  const client = postgres(url, { max: 1, ssl, onnotice: () => {} });
  try {
    await migrate(drizzle(client), { migrationsFolder: migrationsFolder() });
  } finally {
    await client.end();
  }
}
