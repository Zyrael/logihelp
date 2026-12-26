import { DatabaseSync } from 'node:sqlite';
import type { Db } from './db';

/** Переносит поставщиков из dev.db первой версии, сохраняя id. Повторный запуск безопасен. */
export async function importSuppliers(db: Db, file: string) {
  const old = new DatabaseSync(file, { readOnly: true });
  const rows = old
    .prepare('SELECT id, name, url, address, contacts, additionalData FROM Supplier')
    .all() as {
    id: number;
    name: string;
    url: string | null;
    address: string | null;
    contacts: string | null;
    additionalData: string | null;
  }[];
  old.close();
  let added = 0;
  let skipped = 0;
  for (const row of rows) {
    const existing = await db.supplier.findUnique({ where: { id: Number(row.id) } });
    if (existing) {
      skipped++;
      continue;
    }
    await db.supplier.create({ data: { ...row, id: Number(row.id) } });
    added++;
  }
  return { added, skipped };
}
