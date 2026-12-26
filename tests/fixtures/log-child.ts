// Запускается отдельным процессом: так весь журнал приложения виден в stdout.
import { buildApp } from '../../server/app';
import { createDb } from '../../server/db';

const db = createDb();
const app = await buildApp({ db, logger: true });
const token = process.env.TOKEN!;
for (const url of JSON.parse(process.env.URLS!) as string[]) {
  await app.inject({ method: 'GET', url: url.replace('TOKEN', token) });
}
await app.close();
await db.$disconnect();
