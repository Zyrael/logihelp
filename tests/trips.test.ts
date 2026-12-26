import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { daysFromNow, setup, today } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
let api: ReturnType<typeof t.as>;
const ids: number[] = [];
beforeAll(async () => {
  t = await setup();
  api = t.as(await t.login('vera'));
  for (const name of ['Альфа', 'Бета', 'Гамма']) {
    ids.push((await api('POST', '/api/suppliers', { name, address: `${name} адрес`, contacts: '+7 900 000-00-00' })).body.id);
  }
});
afterAll(() => t.close());

const create = async (extra: object = {}) => {
  const res = await api('POST', '/api/trips', {
    date: today(),
    driver: 'Иван',
    stops: [{ supplierId: ids[0], task: 'забрать' }, { supplierId: ids[1] }],
    ...extra,
  });
  expect(res.status).toBe(201);
  return res.body;
};
const status = (id: number, value: string) => api('POST', `/api/trips/${id}/status`, { status: value });
const shared = (token: string, method = 'GET', body?: object) => t.as()(method, `/api/shared/${token}`, body);
const issue = async (extra: object = {}) => {
  const trip = await create(extra);
  const issued = (await status(trip.id, 'issued')).body;
  const { token } = (await api('POST', `/api/trips/${trip.id}/share`)).body;
  return { trip: issued, token: token as string };
};

describe('editing', () => {
  it('validates input', async () => {
    for (const body of [
      { date: '2026-02-30' },
      { date: today(), stops: [{ supplierId: ids[0] }, { supplierId: ids[0] }] },
      { date: today(), stops: [{ supplierId: 123456 }] },
    ]) {
      expect((await api('POST', '/api/trips', body)).status).toBe(400);
    }
  });

  it('rejects stale versions without touching the trip', async () => {
    const trip = await create();
    const first = await api('PATCH', `/api/trips/${trip.id}`, { version: trip.version, title: 'первый' });
    expect(first.status).toBe(200);
    const stale = await api('PATCH', `/api/trips/${trip.id}`, { version: trip.version, title: 'второй', stops: [] });
    expect(stale.status).toBe(409);
    const now = (await api('GET', `/api/trips/${trip.id}`)).body;
    expect(now.title).toBe('первый');
    expect(now.stops).toHaveLength(2);
    expect((await api('PATCH', '/api/trips/99999', { version: 1 })).status).toBe(404);
  });

  it('of simultaneous saves with one version exactly one wins', async () => {
    const trip = await create();
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        api('PATCH', `/api/trips/${trip.id}`, { version: trip.version, title: `t${i}` }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409, 409, 409]);
  });

  it('parallel writes do not fail on the SQLite lock', async () => {
    const trips = await Promise.all(Array.from({ length: 10 }, () => create()));
    const results = await Promise.all(trips.map((x) => status(x.id, 'issued')));
    expect(results.map((r) => r.status)).toEqual(Array(10).fill(200));
  });

  it('reorders stops', async () => {
    const trip = await create();
    const res = await api('PATCH', `/api/trips/${trip.id}`, {
      version: trip.version,
      stops: [{ supplierId: ids[2] }, { supplierId: ids[0], task: 'x' }],
    });
    expect(res.body.stops.map((s: any) => s.name)).toEqual(['Гамма', 'Альфа']);
  });
});

describe('status and snapshot', () => {
  it('allows only draft<->issued<->done', async () => {
    const trip = await create();
    expect((await status(trip.id, 'done')).status).toBe(400);
    expect((await status(trip.id, 'issued')).body.status).toBe('issued');
    expect((await api('PATCH', `/api/trips/${trip.id}`, { version: 2, title: 'x' })).status).toBe(409);
    expect((await api('DELETE', `/api/trips/${trip.id}`)).status).toBe(400);
    expect((await status(trip.id, 'done')).body.status).toBe('done');
    expect((await status(trip.id, 'draft')).status).toBe(400);
    expect((await api('DELETE', `/api/trips/${trip.id}`)).status).toBe(400);
    expect((await status(trip.id, 'issued')).body.status).toBe('issued');
    expect((await status(trip.id, 'draft')).body.status).toBe('draft');
    expect((await api('DELETE', `/api/trips/${trip.id}`)).status).toBe(200);
  });

  it('cannot issue an empty trip', async () => {
    const trip = await create({ stops: [] });
    expect((await status(trip.id, 'issued')).status).toBe(400);
  });

  it('keeps the card as it was when issued, even after edit and delete', async () => {
    const { id } = (await api('POST', '/api/suppliers', { name: 'Дельта', address: 'старый' })).body;
    const draft = await create({ stops: [{ supplierId: id }] });
    const { trip, token } = await issue({ stops: [{ supplierId: id }] });
    await api('PATCH', `/api/suppliers/${id}`, { name: 'Дельта-2', address: 'новый', contacts: 'появились' });
    await api('DELETE', `/api/suppliers/${id}`);
    const issued = (await api('GET', `/api/trips/${trip.id}`)).body.stops[0];
    expect(issued).toMatchObject({ name: 'Дельта', address: 'старый', contacts: null, supplierDeleted: true });
    expect((await shared(token)).body.stops[0]).toMatchObject({ name: 'Дельта', address: 'старый' });
    expect((await api('GET', `/api/trips/${draft.id}`)).body.stops[0]).toMatchObject({ name: 'Дельта-2', address: 'новый' });
  });

  it('shows issued trips in supplier history', async () => {
    const { trip } = await issue({ stops: [{ supplierId: ids[2], task: 'история' }] });
    const visits = (await api('GET', `/api/suppliers/${ids[2]}`)).body.visits;
    expect(visits.map((v: any) => v.tripId)).toContain(trip.id);
  });
});

describe('templates and copy', () => {
  it('a template cannot be issued or shared, can be copied and deleted', async () => {
    const template = await create({ isTemplate: true, title: 'по средам' });
    expect((await status(template.id, 'issued')).status).toBe(400);
    expect((await api('POST', `/api/trips/${template.id}/share`)).status).toBe(400);
    const copy = (await api('POST', `/api/trips/${template.id}/copy`, { date: today() })).body;
    expect(copy).toMatchObject({ isTemplate: false, status: 'draft', title: 'по средам', driver: 'Иван', version: 1 });
    expect(copy.stops.map((s: any) => s.task)).toEqual(['забрать', '']);
    expect((await api('DELETE', `/api/trips/${template.id}`)).status).toBe(200);
  });

  it('copy drops driver marks and deleted suppliers', async () => {
    const { id } = (await api('POST', '/api/suppliers', { name: 'Эпсилон' })).body;
    const { trip, token } = await issue({ stops: [{ supplierId: id }, { supplierId: ids[0] }] });
    await shared(token, 'PATCH', { stopId: trip.stops[1].id, visit: 'problem', comment: 'закрыто' });
    await api('DELETE', `/api/suppliers/${id}`);
    const copy = (await api('POST', `/api/trips/${trip.id}/copy`, { date: daysFromNow(7) })).body;
    expect(copy.stops).toHaveLength(1);
    expect(copy.stops[0]).toMatchObject({ visit: 'pending', driverComment: '', visitedAt: null });
    expect(copy.shareExpiresAt).toBeNull();
  });

  it('old templates stay listed however many newer trips there are', async () => {
    const template = await create({ isTemplate: true, date: '2020-01-01' });
    await t.db.trip.createMany({ data: Array.from({ length: 310 }, () => ({ date: today() })) });
    const list = (await api('GET', '/api/trips')).body;
    expect(list.map((x: any) => x.id)).toContain(template.id);
  });
});

describe('share link', () => {
  it('is refused for drafts and long-past trips', async () => {
    const draft = await create();
    expect((await api('POST', `/api/trips/${draft.id}/share`)).status).toBe(400);
    const old = await create({ date: '2020-01-01' });
    await status(old.id, 'issued');
    expect((await api('POST', `/api/trips/${old.id}/share`)).status).toBe(400);
  });

  it('opens only its trip, with no internal ids of suppliers; only the hash is stored', async () => {
    const a = await issue({ title: 'A' });
    const b = await issue({ title: 'B' });
    const res = await shared(a.token);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(a.trip.id);
    expect(res.body.stops.every((s: any) => !('supplierId' in s) && !('supplierDeleted' in s))).toBe(true);
    expect(res.body).not.toHaveProperty('version');
    expect(res.raw.headers['cache-control']).toBe('no-store');
    expect((await shared(b.token)).body.id).toBe(b.trip.id);
    const link = await t.db.shareLink.findFirstOrThrow({ where: { tripId: a.trip.id } });
    expect(link.tokenHash).not.toBe(a.token);
    expect(link.expiresAt.toISOString()).toBe(
      new Date(Date.parse(`${today()}T23:59:59Z`) + 48 * 3600e3).toISOString(),
    );
  });

  it('is not a session and not the database hash', async () => {
    const { trip, token } = await issue();
    const link = await t.db.shareLink.findFirstOrThrow({ where: { tripId: trip.id, revokedAt: null } });
    expect((await shared(link.tokenHash)).status).toBe(404);
    expect((await shared('wrong')).status).toBe(404);
    expect((await t.as(`sid=${token}`)('GET', '/api/suppliers')).status).toBe(401);
  });

  it('marks own stops only', async () => {
    const a = await issue();
    const b = await issue();
    const foreign = await shared(a.token, 'PATCH', { stopId: b.trip.stops[0].id, visit: 'visited' });
    expect(foreign.status).toBe(404);
    expect((await t.db.stop.findUniqueOrThrow({ where: { id: b.trip.stops[0].id } })).visit).toBe('pending');
    const own = await shared(a.token, 'PATCH', { stopId: a.trip.stops[0].id, visit: 'visited', comment: 'ок' });
    expect(own.body.stops[0]).toMatchObject({ visit: 'visited', driverComment: 'ок' });
    expect(own.body.stops[0].visitedAt).not.toBeNull();
    const undo = await shared(a.token, 'PATCH', { stopId: a.trip.stops[0].id, visit: 'pending' });
    expect(undo.body.stops[0].visitedAt).toBeNull();
    expect((await shared(a.token, 'PATCH', { stopId: a.trip.stops[0].id, visit: 'x' })).status).toBe(400);
  });

  it('done trip is read-only', async () => {
    const { trip, token } = await issue();
    await status(trip.id, 'done');
    expect((await shared(token)).status).toBe(200);
    expect((await shared(token, 'PATCH', { stopId: trip.stops[0].id, visit: 'visited' })).status).toBe(409);
    expect((await t.db.stop.findUniqueOrThrow({ where: { id: trip.stops[0].id } })).visit).toBe('pending');
  });

  it('is hidden while the trip is back in draft', async () => {
    const { trip, token } = await issue();
    await status(trip.id, 'draft');
    expect((await shared(token)).status).toBe(404);
    expect((await shared(token, 'PATCH', { stopId: trip.stops[0].id, visit: 'visited' })).status).toBe(404);
  });

  it('stops working on revoke, replacement, expiry and trip deletion', async () => {
    const { trip, token } = await issue();
    const next = (await api('POST', `/api/trips/${trip.id}/share`)).body.token;
    expect((await shared(token)).status).toBe(404);
    expect((await shared(next)).status).toBe(200);
    expect((await api('DELETE', `/api/trips/${trip.id}/share`)).status).toBe(200);
    expect((await shared(next)).status).toBe(404);

    const third = (await api('POST', `/api/trips/${trip.id}/share`)).body.token;
    await t.db.shareLink.updateMany({ where: { tripId: trip.id }, data: { expiresAt: new Date(Date.now() - 1) } });
    expect((await shared(third)).status).toBe(404);
    expect((await shared(third, 'PATCH', { stopId: trip.stops[0].id, visit: 'visited' })).status).toBe(404);
    expect((await api('GET', `/api/trips/${trip.id}`)).body.shareExpiresAt).toBeNull();

    const fourth = (await api('POST', `/api/trips/${trip.id}/share`)).body.token;
    await status(trip.id, 'draft');
    await api('DELETE', `/api/trips/${trip.id}`);
    expect((await shared(fourth)).status).toBe(404);
  });
});
