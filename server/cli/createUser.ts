import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { hashPassword } from '../auth';
import { createDb } from '../db';
import { password, role, username } from '../validation';

const { values } = parseArgs({
  options: { username: { type: 'string' }, role: { type: 'string', default: 'admin' } },
});

let secret = process.env.PASSWORD;
if (!secret) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  secret = await rl.question('Пароль (виден при вводе): ');
  rl.close();
}

const name = username.parse(values.username);
const passwordHash = await hashPassword(password.parse(secret));
const userRole = role.parse(values.role);
const db = createDb();
const user = await db.user.upsert({
  where: { username: name },
  create: { username: name, passwordHash, role: userRole },
  update: { passwordHash, role: userRole },
});
// Смена пароля отсюда тоже завершает все открытые сессии.
await db.session.deleteMany({ where: { userId: user.id } });
console.log(`Пользователь ${name} (${userRole}) сохранён`);
await db.$disconnect();
