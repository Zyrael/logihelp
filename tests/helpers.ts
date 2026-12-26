import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { InjectOptions } from 'fastify';
import { buildApp, type AppOptions } from '../server/app';
import { hashPassword } from '../server/auth';
import { createDb } from '../server/db';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const PASSWORD = 'correct horse 1';

export function tempDb() {
  const dir = mkdtempSync(join(tmpdir(), 'logihelp-test-'));
  const url = `file:${join(dir, 'test.db')}`;
  execFileSync(join(root, 'node_modules/.bin/prisma'), ['migrate', 'deploy'], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
  return { dir, url, db: createDb(url), remove: () => rmSync(dir, { recursive: true, force: true }) };
}

export async function setup(options: Partial<AppOptions> = {}) {
  const tmp = tempDb();
  const app = await buildApp({ db: tmp.db, ...options });
  const passwordHash = await hashPassword(PASSWORD);
  await tmp.db.user.createMany({
    data: [
      { username: 'boss', role: 'admin', passwordHash },
      { username: 'vera', role: 'logist', passwordHash },
    ],
  });

  // Адрес меняется на каждый вход, чтобы не упираться в ограничитель.
  let ip = 0;
  async function login(username: string, password = PASSWORD) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { username, password },
      remoteAddress: `10.0.${Math.floor(ip / 250)}.${(ip++ % 250) + 1}`,
    });
    if (res.statusCode !== 200) throw new Error(`login failed: ${res.statusCode} ${res.body}`);
    return `sid=${res.cookies.find((c) => c.name === 'sid')!.value}`;
  }

  const as = (cookie?: string) => async (method: string, url: string, payload?: object) => {
    const res = await app.inject({
      method: method as InjectOptions['method'],
      url,
      payload,
      headers: cookie ? { cookie } : {},
    } as InjectOptions);
    return { status: res.statusCode, body: res.body ? safeJson(res.body) : null, raw: res };
  };

  const close = async () => {
    await app.close();
    await tmp.db.$disconnect();
    tmp.remove();
  };
  return { ...tmp, app, login, as, close };
}

const safeJson = (s: string): any => {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
};

export const today = () => new Date().toISOString().slice(0, 10);
export const daysFromNow = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
