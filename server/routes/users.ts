import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../app';
import { hashPassword } from '../auth';
import type { Db } from '../db';
import { idParams, password, role, username } from '../validation';

export default async function (app: FastifyInstance, { db }: { db: Db }) {
  const config = { access: 'admin' as const };
  const select = { id: true, username: true, role: true };

  app.get('/api/users', { config }, () => db.user.findMany({ select, orderBy: { username: 'asc' } }));

  app.post('/api/users', { config }, async (req, reply) => {
    const body = z.object({ username, password, role }).parse(req.body);
    if (await db.user.findUnique({ where: { username: body.username } })) {
      throw new HttpError(409, 'Такой логин уже есть');
    }
    reply.status(201);
    return db.user.create({
      data: {
        username: body.username,
        role: body.role,
        passwordHash: await hashPassword(body.password),
      },
      select,
    });
  });

  app.patch('/api/users/:id', { config }, async (req) => {
    const { id } = idParams.parse(req.params);
    const body = z.object({ password }).parse(req.body);
    const { count } = await db.user.updateMany({
      where: { id },
      data: { passwordHash: await hashPassword(body.password) },
    });
    if (!count) throw new HttpError(404, 'Пользователь не найден');
    await db.session.deleteMany({ where: { userId: id } });
    return { ok: true };
  });

  app.delete('/api/users/:id', { config }, async (req) => {
    const { id } = idParams.parse(req.params);
    if (id === req.user!.id) throw new HttpError(400, 'Нельзя удалить самого себя');
    await db.user.deleteMany({ where: { id } });
    return { ok: true };
  });
}
