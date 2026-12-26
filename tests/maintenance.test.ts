import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { backup } from '../server/backup';
import { createDb } from '../server/db';
import { importSuppliers } from '../server/import';
import { tempDb } from './helpers';

let tmp: ReturnType<typeof tempDb>;
beforeAll(() => {
  tmp = tempDb();
});
afterAll(async () => {
  await tmp.db.$disconnect();
  tmp.remove();
});

describe('importSuppliers', () => {
  it('copies the old table keeping ids, is repeatable, and leaves new ids free', async () => {
    const file = join(tmp.dir, 'old.db');
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE "Supplier" ("id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
      "name" TEXT NOT NULL, "url" TEXT, "address" TEXT, "contacts" TEXT, "additionalData" TEXT)`);
    const insert = old.prepare('INSERT INTO Supplier VALUES (?,?,?,?,?,?)');
    insert.run(3, 'Старый', 'old.ru', 'ул. Мира', '8 900 111-22-33\n8 912 345-67-89', null);
    insert.run(40, 'Ещё', null, null, null, 'заметка');
    old.close();

    expect(await importSuppliers(tmp.db, file)).toEqual({ added: 2, skipped: 0 });
    expect(await importSuppliers(tmp.db, file)).toEqual({ added: 0, skipped: 2 });
    expect(await tmp.db.supplier.findUnique({ where: { id: 3 } })).toMatchObject({
      name: 'Старый',
      url: 'old.ru',
      contacts: '8 900 111-22-33\n8 912 345-67-89',
      deletedAt: null,
    });
    expect((await tmp.db.supplier.create({ data: { name: 'новый' } })).id).toBeGreaterThan(40);
  });

  it('fails on a missing file instead of creating one', async () => {
    await expect(importSuppliers(tmp.db, join(tmp.dir, 'nope.db'))).rejects.toThrow();
    expect(readdirSync(tmp.dir)).not.toContain('nope.db');
  });
});

describe('backup', () => {
  it('writes a readable copy once a day and keeps 14', async () => {
    const dir = join(tmp.dir, "бэкап 'копии'");
    mkdirSync(dir);
    for (let i = 1; i <= 20; i++) writeFileSync(join(dir, `logihelp-2000-01-${String(i).padStart(2, '0')}.db`), '');
    writeFileSync(join(dir, 'keep.txt'), '');
    await backup(tmp.db, dir);
    await backup(tmp.db, dir);
    const files = readdirSync(dir).sort();
    expect(files).toContain('keep.txt');
    expect(files.filter((f) => f.endsWith('.db'))).toHaveLength(14);
    expect(files).not.toContain('logihelp-2000-01-07.db');
    const name = `logihelp-${new Date().toISOString().slice(0, 10)}.db`;
    const copy = createDb(`file:${join(dir, name)}`);
    expect(await copy.supplier.count()).toBe(await tmp.db.supplier.count());
    await copy.$disconnect();
  });
});
