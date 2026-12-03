import { buildApp } from './app';
import { createDb, runMigrations } from './db';
import { loadEnv } from './env';

async function main() {
  const env = loadEnv();
  await runMigrations(env.DATABASE_URL);
  const { db, client } = createDb(env.DATABASE_URL);
  const app = await buildApp(env, db);
  await app.listen({ port: env.PORT, host: env.HOST });

  const shutdown = async () => {
    await app.close();
    await client.end({ timeout: 5 });
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
