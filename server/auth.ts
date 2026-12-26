import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import type { Db } from './db';

export const SESSION_COOKIE = 'sid';
export const SESSION_DAYS = 30;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
export const hashPassword = (password: string) => argon2.hash(password, { type: argon2.argon2id });

// Для несуществующего логина проверяем фиктивный хеш, чтобы ответ занимал столько же времени.
const dummyHash = hashPassword(newToken());

export async function checkLogin(db: Db, username: string, password: string) {
  const user = await db.user.findUnique({ where: { username } });
  const ok = await argon2.verify(user?.passwordHash ?? (await dummyHash), password);
  return user && ok ? user : null;
}

export async function startSession(db: Db, userId: number) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 864e5);
  await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await db.session.create({ data: { id: hashToken(token), userId, expiresAt } });
  return token;
}

export async function sessionUser(db: Db, token: string | undefined) {
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { id: hashToken(token) },
    include: { user: true },
  });
  if (!session || session.expiresAt < new Date()) return null;
  const { id, username, role } = session.user;
  return { id, username, role: role as 'admin' | 'logist' };
}
