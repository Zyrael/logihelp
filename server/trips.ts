import type { Prisma } from '@prisma/client';
import type { Stop, Trip, TripStatus, Visit } from '../shared/types';
import { HttpError } from './app';
import type { Db } from './db';

export const tripInclude = {
  stops: { include: { supplier: true }, orderBy: { position: 'asc' } },
  shareLinks: { where: { revokedAt: null }, orderBy: { id: 'desc' }, take: 1 },
} satisfies Prisma.TripInclude;

type TripRow = Prisma.TripGetPayload<{ include: typeof tripInclude }>;

/** У черновика поля берутся из карточки, у выданного рейса — из снимка. */
export function toStop(row: TripRow['stops'][number], status: string): Stop {
  const source = status === 'draft' ? row.supplier : row;
  return {
    id: row.id,
    supplierId: row.supplierId,
    task: row.task,
    name: source.name ?? row.supplier.name,
    url: source.url,
    address: source.address,
    contacts: source.contacts,
    additionalData: source.additionalData,
    visit: row.visit as Visit,
    driverComment: row.driverComment,
    visitedAt: row.visitedAt?.toISOString() ?? null,
    supplierDeleted: row.supplier.deletedAt !== null,
  };
}

export function toTrip(row: TripRow): Trip {
  const link = row.shareLinks[0];
  return {
    id: row.id,
    date: row.date,
    title: row.title,
    driver: row.driver,
    comment: row.comment,
    status: row.status as TripStatus,
    isTemplate: row.isTemplate,
    version: row.version,
    shareExpiresAt: link && link.expiresAt > new Date() ? link.expiresAt.toISOString() : null,
    stops: row.stops.map((s) => toStop(s, row.status)),
  };
}

export async function loadTrip(db: Db | Prisma.TransactionClient, id: number) {
  const trip = await db.trip.findUnique({ where: { id }, include: tripInclude });
  if (!trip) throw new HttpError(404, 'Рейс не найден');
  return trip;
}
