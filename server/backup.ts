import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Db } from './db';

const KEEP = 14;

export async function backup(db: Db, dir: string) {
  mkdirSync(dir, { recursive: true });
  const file = resolve(join(dir, `logihelp-${new Date().toISOString().slice(0, 10)}.db`));
  if (!existsSync(file)) await db.$executeRaw`VACUUM INTO ${file}`;
  const copies = readdirSync(dir).filter((f) => /^logihelp-.*\.db$/.test(f)).sort();
  for (const old of copies.slice(0, -KEEP)) rmSync(join(dir, old));
}
