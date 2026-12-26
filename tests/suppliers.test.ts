import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
let api: ReturnType<typeof t.as>;
beforeAll(async () => {
  t = await setup();
  api = t.as(await t.login('vera'));
  for (const s of [
    { name: 'ООО «Стройдом»', url: 'https://www.stroydom.ru', contacts: '8 (900) 111-22-33 Пётр', address: 'г. Тверь, ул. Советская, 1' },
    { name: 'Берёзка', contacts: '+7 912 345-67-89' },
    { name: 'Крепёж Маркет', additionalData: 'метизы и саморезы' },
    { name: 'Электросила', address: 'Складской проезд, 5' },
  ]) {
    expect((await api('POST', '/api/suppliers', s)).status).toBe(201);
  }
});
afterAll(() => t.close());

const names = async (q: string) =>
  (await api('GET', `/api/suppliers?q=${encodeURIComponent(q)}`)).body.items.map((s: any) => s.name);

describe('validation', () => {
  it.each([
    {},
    { name: '   ' },
    { name: 'x'.repeat(201) },
    { name: 'a', url: 'javascript:alert(1)' },
    { name: 'a', url: 'ftp://host.ru' },
    { name: 'a', url: 'stroydom' },
    { name: 'a', contacts: 'x'.repeat(1001) },
    { name: 'a', address: 5 },
  ])('rejects %j', async (body) => {
    expect((await api('POST', '/api/suppliers', body)).status).toBe(400);
  });

  it('normalises whitespace, empties to null, ignores extra fields', async () => {
    const res = await api('POST', '/api/suppliers', {
      name: '  Два   слова ',
      address: '   ',
      url: '',
      id: 999,
      deletedAt: '2020-01-01',
    });
    expect(res.body).toMatchObject({ name: 'Два слова', address: null, url: null, contacts: null });
    expect(res.body.id).not.toBe(999);
    expect((await api('GET', `/api/suppliers/${res.body.id}`)).status).toBe(200);
    await api('DELETE', `/api/suppliers/${res.body.id}`);
  });
});

describe('soft delete', () => {
  it('hides, blocks edits, and restores', async () => {
    const { id } = (await api('POST', '/api/suppliers', { name: 'Временный' })).body;
    expect((await api('DELETE', `/api/suppliers/${id}`)).status).toBe(200);
    expect(await names('Временный')).toEqual([]);
    expect((await api('GET', `/api/suppliers/${id}`)).status).toBe(404);
    expect((await api('PATCH', `/api/suppliers/${id}`, { name: 'y' })).status).toBe(404);
    expect(await t.db.supplier.findUnique({ where: { id } })).not.toBeNull();
    expect((await api('POST', `/api/suppliers/${id}/restore`)).status).toBe(200);
    expect(await names('Временный')).toEqual(['Временный']);
    expect((await api('DELETE', '/api/suppliers/100000')).status).toBe(404);
  });
});

describe('search', () => {
  it.each([
    ['стройдом', 'ООО «Стройдом»'],
    ['стройдмо', 'ООО «Стройдом»'],
    ['стройдм', 'ООО «Стройдом»'],
    ['березка', 'Берёзка'],
    ['БЕРЁЗКА', 'Берёзка'],
    ['крепеж', 'Крепёж Маркет'],
    ['саморезы', 'Крепёж Маркет'],
    ['електросила', 'Электросила'],
    ['стройдом тверь', 'ООО «Стройдом»'],
    ['89001112233', 'ООО «Стройдом»'],
    ['+7 900 111-22-33', 'ООО «Стройдом»'],
    ['111-22-33', 'ООО «Стройдом»'],
    ['+7 900 111', 'ООО «Стройдом»'],
    ['8 912 345', 'Берёзка'],
    ['9123456789', 'Берёзка'],
  ])('%s finds %s', async (q, expected) => {
    expect(await names(q)).toEqual([expected]);
  });

  it('requires every word and returns nothing for noise', async () => {
    expect(await names('стройдом казань')).toEqual([]);
    expect(await names('zzzzzz')).toEqual([]);
    expect(await names('55555555')).toEqual([]);
  });

  it('paginates and sorts', async () => {
    const res = (await api('GET', '/api/suppliers?limit=2&offset=1&sort=desc')).body;
    expect(res.total).toBe(5); // четыре исходных и восстановленный
    expect(res.items).toHaveLength(2);
  });
});

describe('duplicates', () => {
  const dup = async (params: Record<string, string>) =>
    (await api('GET', `/api/suppliers/duplicates?${new URLSearchParams(params)}`)).body.map((s: any) => s.name);

  it('matches by name without legal form, by host and by phone', async () => {
    expect(await dup({ name: 'стройдом' })).toEqual(['ООО «Стройдом»']);
    expect(await dup({ name: 'Березка ИП' })).toEqual(['Берёзка']);
    expect(await dup({ url: 'http://stroydom.ru/catalog' })).toEqual(['ООО «Стройдом»']);
    expect(await dup({ contacts: 'тел. +7(900)1112233' })).toEqual(['ООО «Стройдом»']);
    expect(await dup({ name: 'Совсем другое', contacts: '+7 999 000 00 00' })).toEqual([]);
    expect(await dup({})).toEqual([]);
  });

  it('can exclude the card being edited', async () => {
    const [s] = (await api('GET', '/api/suppliers?q=Берёзка')).body.items;
    expect(await dup({ name: 'Берёзка', exclude: String(s.id) })).toEqual([]);
  });
});
