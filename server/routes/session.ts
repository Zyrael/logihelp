import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../app';
import {
  checkLogin,
  hashPassword,
  hashToken,
  SESSION_COOKIE,
  SESSION_DAYS,
  startSession,
} from '../auth';
import type { Db } from '../db';
import { password } from '../validation';

export default async function (app: FastifyInstance, { db, cookieSecure }: { db: Db; cookieSecure: boolean }) {
  const cookieOptions = { path: '/', httpOnly: true, secure: cookieSecure, sameSite: 'lax' } as const;

  app.post(
    '/api/session',
    { config: { access: 'public', rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const body = z.object({ username: z.string(), password: z.string().max(200) }).parse(req.body);
      const user = await checkLogin(db, body.username.trim(), body.password);
      if (!user) throw new HttpError(401, 'Неверный логин или пароль');
      const token = await startSession(db, user.id);
      reply.setCookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_DAYS * 86400 });
      return { id: user.id, username: user.username, role: user.role };
    },
  );

  app.get('/api/session', async (req) => req.user);

  app.delete('/api/session', { config: { access: 'public' } }, async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await db.session.deleteMany({ where: { id: hashToken(token) } });
    reply.clearCookie(SESSION_COOKIE, cookieOptions);
    return { ok: true };
  });

  // Смена своего пароля завершает все остальные сессии.
  app.put(
    '/api/session/password',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req) => {
      const body = z.object({ current: z.string().max(200), next: password }).parse(req.body);
      const me = req.user!;
      if (!(await checkLogin(db, me.username, body.current))) {
        throw new HttpError(400, 'Текущий пароль неверен');
      }
      await db.user.update({
        where: { id: me.id },
        data: { passwordHash: await hashPassword(body.next) },
      });
      await db.session.deleteMany({
        where: { userId: me.id, id: { not: hashToken(req.cookies[SESSION_COOKIE]!) } },
      });
      return { ok: true };
    },
  );
}
