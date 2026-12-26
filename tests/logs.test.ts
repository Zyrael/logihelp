import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newToken } from '../server/auth';
import { root, tempDb } from './helpers';

let tmp: ReturnType<typeof tempDb>;
beforeAll(() => {
  tmp = tempDb();
});
afterAll(async () => {
  await tmp.db.$disconnect();
  tmp.remove();
});

describe('driver token never reaches the log', () => {
  it.each([
    '/api/shared/TOKEN',
    '/api/shared/TOKEN?x=1',
    '/%61pi/shared/TOKEN',
    '/api/%73hared/TOKEN',
    '/api/shared/TOKEN/',
    '/API/shared/TOKEN',
    '/api//shared/TOKEN',
    '/d/TOKEN',
    '/d/TOKEN/',
  ])('%s', (url) => {
    const token = newToken();
    const out = execFileSync(join(root, 'node_modules/.bin/tsx'), ['tests/fixtures/log-child.ts'], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: tmp.url, TOKEN: token, URLS: JSON.stringify([url]) },
      encoding: 'utf8',
    });
    expect(out).toContain('incoming request');
    expect(out).not.toContain(token);
  });
});
