import { PrismaClient } from '@prisma/client';

export const createDb = (url?: string) =>
  new PrismaClient(url ? { datasources: { db: { url } } } : undefined);
export type Db = ReturnType<typeof createDb>;
