import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { SharedTrip } from '../../shared/types';
import { HttpError } from '../app';
import { hashToken } from '../auth';
import type { Db } from '../db';
import { loadTrip, toTrip } from '../trips';
import { id } from '../validation';

export default async function (app: FastifyInstance, { db }: { db: Db }) {
  const config = { access: 'public' as const, rateLimit: { max: 120, timeWindow: '1 minute' } };

  const find = async (params: unknown) => {
    const { token } = z.object({ token: z.string().max(100) }).parse(params);
    const link = await db.shareLink.findUnique({ where: { tokenHash: hashToken(token) } });
    const trip = link && !link.revokedAt && link.expiresAt > new Date()
      ? await loadTrip(db, link.tripId)
      : null;
    if (!trip || trip.status === 'draft') {
      throw new HttpError(404, 'Ссылка не действует. Попросите логиста прислать новую.');
    }
    return trip;
  };

  const view = (row: Awaited<ReturnType<typeof find>>): SharedTrip => {
    const { id, date, title, driver, comment, status, stops } = toTrip(row);
    return {
      id,
      date,
      title,
      driver,
      comment,
      status,
      stops: stops.map(({ supplierId: _s, supplierDeleted: _d, ...stop }) => stop),
    };
  };

  app.get('/api/shared/:token', { config }, async (req) => view(await find(req.params)));

  app.patch('/api/shared/:token', { config }, async (req) => {
    const trip = await find(req.params);
    const body = z
      .object({
        stopId: id,
        visit: z.enum(['pending', 'visited', 'problem']),
        comment: z.string().trim().max(500).default(''),
      })
      .parse(req.body);
    if (trip.status !== 'issued') throw new HttpError(409, 'Рейс уже завершён');
    const { count } = await db.stop.updateMany({
      where: { id: body.stopId, tripId: trip.id },
      data: {
        visit: body.visit,
        driverComment: body.comment,
        visitedAt: body.visit === 'pending' ? null : new Date(),
      },
    });
    if (!count) throw new HttpError(404, 'Точка не найдена');
    return view(await loadTrip(db, trip.id));
  });
}
