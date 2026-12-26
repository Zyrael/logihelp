import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { findPhones, hostOf } from '../../shared/contacts';
import { matchScore, normalize, within } from '../../shared/text';
import type { Supplier, SupplierDetails, Visit } from '../../shared/types';
import { HttpError } from '../app';
import type { Db } from '../db';
import { id, idParams, supplierBody } from '../validation';

const select = {
  id: true,
  name: true,
  url: true,
  address: true,
  contacts: true,
  additionalData: true,
};

export default async function (app: FastifyInstance, { db }: { db: Db }) {
  const active = () => db.supplier.findMany({ where: { deletedAt: null }, select });

  app.get('/api/suppliers', async (req) => {
    const query = z
      .object({
        q: z.string().max(200).default(''),
        sort: z.enum(['asc', 'desc']).default('asc'),
        limit: z.coerce.number().int().min(1).max(200).default(50),
        offset: z.coerce.number().int().min(0).default(0),
      })
      .parse(req.query);
    const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
    const direction = query.sort === 'asc' ? 1 : -1;
    const found = (await active())
      .map((item) => ({ item, score: matchScore(item, query.q) }))
      .filter((r) => r.score > 0)
      // Сначала точные совпадения, внутри равных — по алфавиту.
      .sort((a, b) => b.score - a.score || direction * collator.compare(a.item.name, b.item.name));
    return {
      total: found.length,
      items: found.slice(query.offset, query.offset + query.limit).map((r) => r.item),
    };
  });

  app.get('/api/suppliers/duplicates', async (req): Promise<Supplier[]> => {
    const q = z
      .object({
        name: z.string().max(200).default(''),
        url: z.string().max(500).default(''),
        contacts: z.string().max(1000).default(''),
        exclude: id.optional(),
      })
      .parse(req.query);
    const bare = (s: string) =>
      normalize(s)
        .replace(/(^|\s)(ооо|оао|зао|ао|пао|ип)(?=\s|$)/g, ' ')
        .replace(/[^\p{L}\p{N}]/gu, '');
    const name = bare(q.name);
    const host = hostOf(q.url);
    const phones = new Set(findPhones(q.contacts).map((p) => p.href));
    return (await active())
      .filter(
        (s) =>
          s.id !== q.exclude &&
          ((name.length > 2 && within(name, bare(s.name), name.length > 6 ? 1 : 0)) ||
            (host !== '' && hostOf(s.url) === host) ||
            findPhones(s.contacts).some((p) => phones.has(p.href))),
      )
      .slice(0, 3);
  });

  app.get('/api/suppliers/:id', async (req): Promise<SupplierDetails> => {
    const params = idParams.parse(req.params);
    const supplier = await db.supplier.findFirst({
      where: { id: params.id, deletedAt: null },
      select: {
        ...select,
        stops: {
          where: { trip: { status: { not: 'draft' }, isTemplate: false } },
          include: { trip: true },
          orderBy: { trip: { date: 'desc' } },
          take: 20,
        },
      },
    });
    if (!supplier) throw new HttpError(404, 'Поставщик не найден');
    const { stops, ...fields } = supplier;
    return {
      ...fields,
      visits: stops.map((s) => ({
        tripId: s.tripId,
        date: s.trip.date,
        driver: s.trip.driver,
        task: s.task,
        visit: s.visit as Visit,
        driverComment: s.driverComment,
      })),
    };
  });

  app.post('/api/suppliers', async (req, reply) => {
    reply.status(201);
    return db.supplier.create({ data: supplierBody.parse(req.body), select });
  });

  app.patch('/api/suppliers/:id', async (req) => {
    const params = idParams.parse(req.params);
    const data = supplierBody.parse(req.body);
    const { count } = await db.supplier.updateMany({
      where: { id: params.id, deletedAt: null },
      data,
    });
    if (!count) throw new HttpError(404, 'Поставщик не найден');
    return db.supplier.findUniqueOrThrow({ where: { id: params.id }, select });
  });

  // Удаление мягкое: прошлые рейсы не ломаются, и его можно отменить.
  const setDeleted = async (params: unknown, deletedAt: Date | null) => {
    const { count } = await db.supplier.updateMany({
      where: { id: idParams.parse(params).id },
      data: { deletedAt },
    });
    if (!count) throw new HttpError(404, 'Поставщик не найден');
    return { ok: true };
  };
  app.delete('/api/suppliers/:id', (req) => setDeleted(req.params, new Date()));
  app.post('/api/suppliers/:id/restore', (req) => setDeleted(req.params, null));
}
