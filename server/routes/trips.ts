import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { TripSummary, TripStatus } from '../../shared/types';
import { HttpError } from '../app';
import { hashToken, newToken } from '../auth';
import type { Db } from '../db';
import { loadTrip, toTrip } from '../trips';
import { date, id, idParams } from '../validation';

const text = (max: number) => z.string().trim().max(max, 'Слишком длинное значение');
const stops = z
  .array(z.object({ supplierId: id, task: text(500).default('') }))
  .max(100, 'Не больше 100 точек в рейсе')
  .refine((v) => new Set(v.map((s) => s.supplierId)).size === v.length, 'Поставщик уже в рейсе');

export default async function (app: FastifyInstance, { db }: { db: Db }) {
  const checkSuppliers = async (ids: number[]) => {
    const found = await db.supplier.count({ where: { id: { in: ids } } });
    if (found !== ids.length) throw new HttpError(400, 'Поставщик не найден');
  };

  app.get('/api/trips', async (): Promise<TripSummary[]> => {
    const find = (isTemplate: boolean, take?: number) =>
      db.trip.findMany({
        where: { isTemplate },
        include: { stops: { select: { visit: true } } },
        orderBy: [{ date: 'desc' }, { id: 'desc' }],
        take,
      });
    // Ограничиваем только рейсы: шаблоны не должны пропадать из списка со временем.
    const rows = (await Promise.all([find(false, 300), find(true)]))
      .flat()
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
    return rows.map((t) => ({
      id: t.id,
      date: t.date,
      title: t.title,
      driver: t.driver,
      status: t.status as TripStatus,
      isTemplate: t.isTemplate,
      stopCount: t.stops.length,
      visitedCount: t.stops.filter((s) => s.visit === 'visited').length,
      problemCount: t.stops.filter((s) => s.visit === 'problem').length,
    }));
  });

  app.get('/api/trips/:id', async (req) => toTrip(await loadTrip(db, idParams.parse(req.params).id)));

  app.post('/api/trips', async (req, reply) => {
    const body = z
      .object({
        date,
        title: text(100).default(''),
        driver: text(100).default(''),
        comment: text(1000).default(''),
        isTemplate: z.boolean().default(false),
        stops: stops.default([]),
      })
      .parse(req.body);
    await checkSuppliers(body.stops.map((s) => s.supplierId));
    const { stops: list, ...fields } = body;
    const trip = await db.trip.create({
      data: { ...fields, stops: { create: list.map((s, position) => ({ ...s, position })) } },
    });
    reply.status(201);
    return toTrip(await loadTrip(db, trip.id));
  });

  // Копия любого рейса: новый черновик или шаблон, без отметок водителя.
  app.post('/api/trips/:id/copy', async (req, reply) => {
    const body = z.object({ date, isTemplate: z.boolean().default(false) }).parse(req.body);
    const source = await loadTrip(db, idParams.parse(req.params).id);
    const list = source.stops.filter((s) => !s.supplier.deletedAt);
    const trip = await db.trip.create({
      data: {
        ...body,
        title: source.title,
        driver: source.driver,
        comment: source.comment,
        stops: {
          create: list.map((s, position) => ({ supplierId: s.supplierId, task: s.task, position })),
        },
      },
    });
    reply.status(201);
    return toTrip(await loadTrip(db, trip.id));
  });

  app.patch('/api/trips/:id', async (req) => {
    const params = idParams.parse(req.params);
    const body = z
      .object({
        version: z.number().int(),
        date: date.optional(),
        title: text(100).optional(),
        driver: text(100).optional(),
        comment: text(1000).optional(),
        stops: stops.optional(),
      })
      .parse(req.body);
    const { version, stops: list, ...fields } = body;
    if (list) await checkSuppliers(list.map((s) => s.supplierId));
    return db.$transaction(async (tx) => {
      // Условие на version не даёт молча затереть чужие правки.
      const { count } = await tx.trip.updateMany({
        where: { id: params.id, version, status: 'draft' },
        data: { ...fields, version: { increment: 1 } },
      });
      if (!count) {
        const current = await loadTrip(tx, params.id);
        throw new HttpError(
          409,
          current.status === 'draft'
            ? 'Рейс изменили в другом окне — обновите страницу'
            : 'Выданный рейс нельзя изменить: верните его в черновик',
        );
      }
      if (list) {
        // Отметки водителя переживают правку рейса, возвращённого в черновик.
        const before = await tx.stop.findMany({ where: { tripId: params.id } });
        const marks = new Map(
          before.map(({ supplierId, visit, driverComment, visitedAt }) => [
            supplierId,
            { visit, driverComment, visitedAt },
          ]),
        );
        await tx.stop.deleteMany({ where: { tripId: params.id } });
        for (const [position, stop] of list.entries()) {
          await tx.stop.create({
            data: { ...marks.get(stop.supplierId), ...stop, position, tripId: params.id },
          });
        }
      }
      return toTrip(await loadTrip(tx, params.id));
    });
  });

  app.post('/api/trips/:id/status', async (req) => {
    const params = idParams.parse(req.params);
    const { status } = z.object({ status: z.enum(['draft', 'issued', 'done']) }).parse(req.body);
    return db.$transaction(async (tx) => {
      const trip = await loadTrip(tx, params.id);
      if (trip.status === status) return toTrip(trip);
      if (trip.isTemplate) throw new HttpError(400, 'Шаблон нельзя выдать: сначала повторите его');
      const allowed: Record<string, string[]> = {
        draft: ['issued'],
        issued: ['draft', 'done'],
        done: ['issued'],
      };
      if (!allowed[trip.status]?.includes(status)) throw new HttpError(400, 'Так статус не меняется');
      if (trip.status === 'draft') {
        if (!trip.stops.length) throw new HttpError(400, 'В рейсе нет точек');
        for (const stop of trip.stops) {
          const { name, url, address, contacts, additionalData } = stop.supplier;
          await tx.stop.update({
            where: { id: stop.id },
            data: { name, url, address, contacts, additionalData },
          });
        }
      }
      await tx.trip.update({
        where: { id: trip.id },
        data: { status, version: { increment: 1 } },
      });
      return toTrip(await loadTrip(tx, trip.id));
    });
  });

  app.delete('/api/trips/:id', async (req) => {
    const params = idParams.parse(req.params);
    const { count } = await db.trip.deleteMany({
      where: { id: params.id, OR: [{ status: 'draft' }, { isTemplate: true }] },
    });
    if (!count) throw new HttpError(400, 'Удалить можно только черновик или шаблон');
    return { ok: true };
  });

  const revoke = (tripId: number) =>
    db.shareLink.updateMany({ where: { tripId, revokedAt: null }, data: { revokedAt: new Date() } });

  // Токен показывается один раз; новая ссылка отзывает прежнюю.
  app.post('/api/trips/:id/share', async (req) => {
    const trip = await loadTrip(db, idParams.parse(req.params).id);
    if (trip.status === 'draft') throw new HttpError(400, 'Сначала выдайте рейс');
    const expiresAt = new Date(Date.parse(`${trip.date}T23:59:59Z`) + 48 * 3600e3);
    if (expiresAt < new Date()) throw new HttpError(400, 'Дата рейса давно прошла');
    const token = newToken();
    await revoke(trip.id);
    await db.shareLink.create({ data: { tripId: trip.id, tokenHash: hashToken(token), expiresAt } });
    return { token, expiresAt: expiresAt.toISOString() };
  });

  app.delete('/api/trips/:id/share', async (req) => {
    await revoke(idParams.parse(req.params).id);
    return { ok: true };
  });
}
