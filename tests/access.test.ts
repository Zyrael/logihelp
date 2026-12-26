import { mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../server/app';
import { PASSWORD, setup } from './helpers';

// Перехватываем все регистрируемые маршруты, чтобы новый нельзя было молча пропустить.
const routes = vi.hoisted(() => [] as { method: string; url: string; access?: string }[]);
vi.mock('fastify', async (original) => {
  const real = await original<typeof import('fastify')>();
  const factory = (options: object) => {
    const app = real.default(options);
    app.addHook('onRoute', (r) => {
      for (const method of [r.method].flat()) {
        routes.push({ method, url: r.url, access: (r.config as { access?: string } | undefined)?.access });
      }
    });
    return app;
  };
  return { ...real, default: factory };
});

const PUBLIC = [
  'DELETE /api/session',
  'GET /api/shared/:token',
  'HEAD /api/shared/:token',
  'PATCH /api/shared/:token',
  'POST /api/session',
];
const ADMIN = [
  'DELETE /api/users/:id',
  'GET /api/users',
  'HEAD /api/users',
  'PATCH /api/users/:id',
  'POST /api/users',
];

let t: Awaited<ReturnType<typeof setup>>;
let apiRoutes: typeof routes;
beforeAll(async () => {
  t = await setup();
  apiRoutes = [...routes];
});
afterAll(() => t.close());

const concrete = (url: string) => url.replace(':id', '1').replace(':token', 'abc');
const key = (r: { method: string; url: string }) => `${r.method} ${r.url}`;

describe('route access', () => {
  it('sees the routes, all under /api', () => {
    expect(apiRoutes.length).toBeGreaterThan(25);
    expect(apiRoutes.filter((r) => !r.url.startsWith('/api/'))).toEqual([]);
  });

  it('public and admin route sets are exactly the expected ones', () => {
    expect(apiRoutes.filter((r) => r.access === 'public').map(key).sort()).toEqual(PUBLIC);
    expect(apiRoutes.filter((r) => r.access === 'admin').map(key).sort()).toEqual(ADMIN);
  });

  it('refuses anonymous and forged-cookie access to every non-public route', async () => {
    for (const route of apiRoutes.filter((r) => !PUBLIC.includes(key(r)))) {
      for (const cookie of [undefined, 'sid=forged']) {
        const res = await t.as(cookie)(route.method, concrete(route.url), {});
        expect(res.status, `${key(route)} ${cookie}`).toBe(401);
      }
    }
  });

  it('logist gets 403 on every admin route and nothing changes', async () => {
    const vera = t.as(await t.login('vera'));
    const before = await t.db.user.findMany({ orderBy: { id: 'asc' } });
    for (const route of apiRoutes.filter((r) => r.access === 'admin')) {
      const res = await vera(route.method, concrete(route.url), {
        username: 'evil',
        password: 'password123',
        role: 'admin',
      });
      expect(res.status, key(route)).toBe(403);
    }
    expect(await t.db.user.findMany({ orderBy: { id: 'asc' } })).toEqual(before);
  });
});

describe('path tricks over a real socket', () => {
  let port: number;
  let staticApp: Awaited<ReturnType<typeof buildApp>>;
  beforeAll(async () => {
    const dist = join(t.dir, 'dist');
    mkdirSync(dist);
    writeFileSync(join(dist, 'index.html'), '<html>spa</html>');
    staticApp = await buildApp({ db: t.db, staticDir: dist });
    await staticApp.listen({ port: 0, host: '127.0.0.1' });
    port = (staticApp.server.address() as AddressInfo).port;
    await t.db.supplier.create({ data: { name: 'СекретныйПоставщик' } });
  });
  afterAll(() => staticApp.close());

  // http.request не нормализует путь, в отличие от fetch.
  const raw = (path: string, method = 'GET') =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      http
        .request({ port, host: '127.0.0.1', path, method }, (res) => {
          let body = '';
          res.on('data', (c) => (body += c));
          res.on('end', () => resolve({ status: res.statusCode!, body }));
        })
        .on('error', reject)
        .end();
    });

  it.each([
    '/%61pi/suppliers',
    '/api/%73uppliers',
    '/%61%70%69/%75sers',
    '/api/suppliers/',
    '/API/suppliers',
    '/Api/Users',
    '//api/suppliers',
    '/api//suppliers',
    '/api%2Fsuppliers',
    '/api%2fusers',
    '/./api/suppliers',
    '/x/../api/suppliers',
    '/api/shared/../suppliers',
    '/api/shared/%2e%2e/suppliers',
    '/api/shared/..%2Fsuppliers',
    '/api;/suppliers',
    '/api/suppliers;x=1',
    '/api/suppliers#x',
    '/api/suppliers?access=public',
    'http://evil.example/api/suppliers',
    '/%2e%2e/%2e%2e/etc/passwd',
  ])('%s leaks nothing', async (path) => {
    const res = await raw(path);
    expect(res.body).not.toContain('СекретныйПоставщик');
    expect(res.body).not.toContain('passwordHash');
    expect(res.body).not.toContain('boss');
    expect(res.body).not.toContain('root:');
    if (res.status === 200) expect(res.body).toBe('<html>spa</html>');
    else expect([400, 401, 403, 404]).toContain(res.status);
  });

  it('percent-encoded route still requires a session, including HEAD', async () => {
    expect((await raw('/%61pi/suppliers')).status).toBe(401);
    expect((await raw('/api/suppliers', 'HEAD')).status).toBe(401);
  });

  it('unknown API paths are a JSON 404, not the SPA', async () => {
    const res = await raw('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).not.toContain('spa');
  });
});

describe('cross-origin mutations', () => {
  it.each(['http://evil.example', 'null', 'not a url', 'http://localhost.evil.example', 'http://localhost:81'])(
    'rejects Origin %s',
    async (origin) => {
      const cookie = await t.login('boss');
      for (const [method, url, payload] of [
        ['POST', '/api/suppliers', { name: 'x-origin' }],
        ['DELETE', '/api/session', undefined],
        ['POST', '/api/session', { username: 'boss', password: PASSWORD }],
      ] as const) {
        const res = await t.app.inject({ method, url, payload, headers: { cookie, origin } });
        expect(res.statusCode, `${method} ${url}`).toBe(403);
        expect(res.cookies).toHaveLength(0);
      }
      expect((await t.as(cookie)('GET', '/api/session')).status).toBe(200);
    },
  );

  it('accepts same origin and requests without Origin', async () => {
    const cookie = await t.login('boss');
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/suppliers',
      payload: { name: 'same' },
      headers: { cookie, origin: 'https://sklad.example', host: 'sklad.example' },
    });
    expect(res.statusCode).toBe(201);
  });
});
