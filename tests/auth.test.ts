import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../server/app';
import { PASSWORD, root, setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => {
  t = await setup();
});
afterAll(() => t.close());

const attempt = (app: typeof t.app, extra: object = {}, password = 'wrong password') =>
  app.inject({ method: 'POST', url: '/api/session', payload: { username: 'boss', password }, ...extra });

describe('login', () => {
  it('sets a hardened cookie and stores only the token hash', async () => {
    const res = await attempt(t.app, { remoteAddress: '10.9.0.1' }, PASSWORD);
    expect(res.statusCode).toBe(200);
    const cookie = res.cookies.find((c) => c.name === 'sid')!;
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
    expect(await t.db.session.findUnique({ where: { id: cookie.value } })).toBeNull();
    expect(res.body).not.toMatch(/argon|passwordHash/);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('gives the same answer for unknown user and wrong password', async () => {
    const a = await attempt(t.app, { remoteAddress: '10.9.0.2' });
    const b = await t.app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { username: 'ghost', password: 'wrong password' },
      remoteAddress: '10.9.0.2',
    });
    expect([a.statusCode, a.body]).toEqual([401, b.body]);
    expect(b.statusCode).toBe(401);
  });

  it('is rate limited per address, even for the right password', async () => {
    const codes = [];
    for (let i = 0; i < 12; i++) codes.push((await attempt(t.app, { remoteAddress: '10.9.0.3' })).statusCode);
    expect(codes).toEqual([...Array(10).fill(401), 429, 429]);
    expect((await attempt(t.app, { remoteAddress: '10.9.0.3' }, PASSWORD)).statusCode).toBe(429);
    // Без trustProxy заголовок не меняет адрес.
    const spoofed = await attempt(t.app, {
      remoteAddress: '10.9.0.3',
      headers: { 'x-forwarded-for': '1.2.3.4' },
    });
    expect(spoofed.statusCode).toBe(429);
  });

  it('behind a proxy, a client-supplied X-Forwarded-For does not reset the limit', async () => {
    const app = await buildApp({ db: t.db, trustProxy: true });
    const codes = [];
    for (let i = 0; i < 12; i++) {
      // Прокси дописывает настоящий адрес справа; левая часть подделана клиентом.
      const res = await attempt(app, { headers: { 'x-forwarded-for': `1.1.1.${i}, 203.0.113.7` } });
      codes.push(res.statusCode);
    }
    expect(codes.slice(10)).toEqual([429, 429]);
    const other = await attempt(app, { headers: { 'x-forwarded-for': '203.0.113.8' } });
    expect(other.statusCode).toBe(401);
    await app.close();
  });
});

describe('sessions', () => {
  const alive = async (cookie: string) => (await t.as(cookie)('GET', '/api/session')).status === 200;

  it('logout invalidates only that session, server side', async () => {
    const one = await t.login('vera');
    const two = await t.login('vera');
    expect((await t.as(one)('DELETE', '/api/session')).status).toBe(200);
    expect(await alive(one)).toBe(false);
    expect(await alive(two)).toBe(true);
  });

  it('expired session is rejected', async () => {
    const cookie = await t.login('vera');
    await t.db.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await alive(cookie)).toBe(false);
  });

  it('own password change ends the other sessions and the old password', async () => {
    await t.as(await t.login('boss'))('POST', '/api/users', { username: 'petr', password: PASSWORD, role: 'logist' });
    const mine = await t.login('petr');
    const other = await t.login('petr');
    const bad = await t.as(mine)('PUT', '/api/session/password', { current: 'nope nope', next: 'new password 1' });
    expect(bad.status).toBe(400);
    expect(await alive(other)).toBe(true);
    const short = await t.as(mine)('PUT', '/api/session/password', { current: PASSWORD, next: 'short' });
    expect(short.status).toBe(400);
    const ok = await t.as(mine)('PUT', '/api/session/password', { current: PASSWORD, next: 'new password 1' });
    expect(ok.status).toBe(200);
    expect(await alive(mine)).toBe(true);
    expect(await alive(other)).toBe(false);
    await expect(t.login('petr')).rejects.toThrow('401');
    await t.login('petr', 'new password 1');
  });

  it('admin reset and deletion end the user sessions; admin cannot delete self', async () => {
    const boss = t.as(await t.login('boss'));
    const created = await boss('POST', '/api/users', { username: 'olga', password: PASSWORD, role: 'logist' });
    expect(created.status).toBe(201);
    expect(Object.keys(created.body).sort()).toEqual(['id', 'role', 'username']);
    let olga = await t.login('olga');
    expect((await boss('PATCH', `/api/users/${created.body.id}`, { password: 'reset password' })).status).toBe(200);
    expect(await alive(olga)).toBe(false);
    olga = await t.login('olga', 'reset password');
    expect((await boss('DELETE', `/api/users/${created.body.id}`)).status).toBe(200);
    expect(await alive(olga)).toBe(false);

    const me = (await boss('GET', '/api/session')).body;
    expect((await boss('DELETE', `/api/users/${me.id}`)).status).toBe(400);
  });

  it('password hashes never leave the server', async () => {
    const cookie = await t.login('boss');
    for (const url of ['/api/users', '/api/session']) {
      const res = await t.as(cookie)('GET', url);
      expect(res.status).toBe(200);
      expect(res.raw.body).not.toMatch(/argon|passwordHash/);
    }
  });

  it('CLI password reset ends existing sessions', async () => {
    const cookie = await t.login('vera');
    execFileSync(join(root, 'node_modules/.bin/tsx'), ['server/cli/createUser.ts', '--username', 'vera', '--role', 'logist'], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: t.url, PASSWORD: 'cli password 1' },
      stdio: 'pipe',
    });
    expect(await alive(cookie)).toBe(false);
    await t.login('vera', 'cli password 1');
  });
});

describe('errors', () => {
  it('malformed input is 4xx without internals', async () => {
    const boss = t.as(await t.login('boss'));
    for (const [method, url] of [
      ['GET', '/api/suppliers/99999999999'],
      ['DELETE', '/api/trips/99999999999'],
      ['GET', '/api/suppliers/abc'],
      ['GET', '/api/suppliers?limit=100000'],
    ]) {
      const res = await boss(method!, url!);
      expect([400, 404], url).toContain(res.status);
      expect(res.raw.body).not.toMatch(/prisma/i);
    }
    const broken = await t.app.inject({
      method: 'POST',
      url: '/api/session',
      headers: { 'content-type': 'application/json' },
      payload: '{"username":',
      remoteAddress: '10.9.0.9',
    });
    expect(broken.statusCode).toBe(400);
  });
});
