import { createDb } from '../db';
import { importSuppliers } from '../import';

const file = process.argv[2];
if (!file) {
  console.error('Использование: npm run import:old -- путь/к/dev.db');
  process.exit(1);
}
const db = createDb();
const { added, skipped } = await importSuppliers(db, file);
console.log(`Добавлено: ${added}, пропущено (id уже занят): ${skipped}`);
await db.$disconnect();
