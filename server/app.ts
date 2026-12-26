import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import Fastify, { type FastifyServerOptions } from 'fastify';
import { z } from 'zod';
import type { Me } from '../shared/types';
import { SESSION_COOKIE, sessionUser } from './auth';
import type { Db } from './db';
import sessionRoutes from './routes/session';
import sharedRoutes from './routes/shared';
import supplierRoutes from './routes/suppliers';
import tripRoutes from './routes/trips';
import userRoutes from './routes/users';

export type Access = 'public' | 'user' | 'admin';

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: Access;
  }
  interface FastifyRequest {
    user: Me | null;
  }
}

export interface AppOptions {
  db: Db;
  cookieSecure?: boolean;
  trustProxy?: boolean;
  logger?: boolean;
  staticDir?: string;
}

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

export async function buildApp(opts: AppOptions) {
  const logger: FastifyServerOptions['logger'] = opts.logger
    ? {
        // Токен ссылки водителя не должен попадать в журнал.
        serializers: {
          req: (req) => ({
            method: req.method,
            // Второе правило ловит токен в любом искажённом пути (/API/…, /api/%73hared/…).
            url: req.url
              .replace(/(\/(?:api\/shared|d)\/)[^/?]+/, '$1***')
              .replace(/[\w-]{40,}/g, '***'),
          }),
        },
      }
    : false;
  // Доверяем ровно одному прокси: левую часть X-Forwarded-For клиент может подделать.
  // (Число вместо функции в Fastify 5 не доверяет никому.)
  const trustProxy = opts.trustProxy ? (_address: string, hop: number) => hop === 0 : false;
  const app = Fastify({ logger, trustProxy, bodyLimit: 256 * 1024 });

  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  app.decorateRequest('user', null);

  // Всё под /api закрыто, пока маршрут явно не объявит другой доступ.
  app.addHook('onRequest', async (req, reply) => {
    // Смотрим на найденный маршрут, а не на строку URL: /%61pi/… ведёт туда же, что и /api/….
    if (!req.routeOptions.url?.startsWith('/api/')) return;
    reply.header('Cache-Control', 'no-store');
    const origin = req.headers.origin;
    if (req.method !== 'GET' && origin && URL.parse(origin)?.host !== req.host) {
      throw new HttpError(403, 'Запрос с чужого сайта отклонён');
    }
    const access = req.routeOptions.config.access ?? 'user';
    if (access === 'public') return;
    req.user = await sessionUser(opts.db, req.cookies[SESSION_COOKIE]);
    if (!req.user) throw new HttpError(401, 'Нужно войти');
    if (access === 'admin' && req.user.role !== 'admin') {
      throw new HttpError(403, 'Доступно только администратору');
    }
  });

  app.addHook('onSend', async (_req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, req, reply) => {
    if (error instanceof z.ZodError) {
      return reply.status(400).send({ message: error.issues[0]?.message ?? 'Неверные данные' });
    }
    const status = error.statusCode ?? 500;
    if (status >= 500) req.log.error(error);
    const message =
      status === 429
        ? 'Слишком много попыток, подождите минуту'
        : status >= 500
          ? 'Ошибка сервера'
          : error.message;
    return reply.status(status).send({ message });
  });

  const deps = { db: opts.db, cookieSecure: opts.cookieSecure ?? true };
  await app.register(sessionRoutes, deps);
  await app.register(supplierRoutes, deps);
  await app.register(tripRoutes, deps);
  await app.register(sharedRoutes, deps);
  await app.register(userRoutes, deps);

  const spa = !!opts.staticDir && existsSync(opts.staticDir);
  if (spa) await app.register(fastifyStatic, { root: opts.staticDir! });
  // Свой обработчик нужен всегда: стандартный пишет в журнал адрес целиком, вместе с токеном.
  app.setNotFoundHandler((req, reply) =>
    spa && req.method === 'GET' && !req.url.startsWith('/api/')
      ? reply.sendFile('index.html')
      : reply.status(404).send({ message: 'Не найдено' }),
  );

  return app;
}
