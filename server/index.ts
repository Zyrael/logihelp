import { fileURLToPath } from 'node:url';
import { buildApp } from './app';
import { backup } from './backup';
import { createDb } from './db';

const env = process.env;
const production = env.NODE_ENV === 'production';
const db = createDb();
const app = await buildApp({
  db,
  logger: true,
  cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE !== 'false' : production,
  trustProxy: env.TRUST_PROXY === 'true',
  staticDir: production ? fileURLToPath(new URL('../dist', import.meta.url)) : undefined,
});

if (env.BACKUP_DIR) {
  const dir = env.BACKUP_DIR;
  const run = () => backup(db, dir).catch((e) => app.log.error(e, 'backup failed'));
  void run();
  setInterval(run, 3600e3).unref();
}

await app.listen({ port: Number(env.PORT) || 3000, host: env.HOST || '0.0.0.0' });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close();
    await db.$disconnect();
    process.exit(0);
  });
}
