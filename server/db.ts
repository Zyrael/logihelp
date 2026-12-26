import { PrismaClient } from '@prisma/client';

export function createDb(url = process.env.DATABASE_URL) {
  if (!url) return new PrismaClient();
  // SQLite пишет по одному: при нескольких соединениях параллельные записи падают по тайм-ауту.
  const single = url.includes('connection_limit=')
    ? url
    : `${url}${url.includes('?') ? '&' : '?'}connection_limit=1`;
  return new PrismaClient({ datasources: { db: { url: single } } });
}
export type Db = ReturnType<typeof createDb>;
