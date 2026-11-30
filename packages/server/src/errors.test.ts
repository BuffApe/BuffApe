import { ok, route } from '@buffcore/contracts';
import { defineEntity, defineMigration, p, primaryId } from '@buffcore/db';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AppError, flushOrConflict, isAppError } from './errors.ts';
import { defineModule, handle } from './module.ts';
import { actAs, createTestApp, type TestApp } from './testing.ts';

const Tag = defineEntity({
  name: 'Tag',
  tableName: 'clash_tags',
  properties: { id: primaryId(), name: p.text().unique() },
});

const addTag = route({
  name: 'post_tags',
  method: 'POST',
  path: '/v1/tags',
  body: z.object({ name: z.string(), own: z.boolean().optional() }),
  response: ok,
});

const clash = defineModule({
  key: 'clash',
  description: 'A module for testing flushOrConflict.',
  entities: [Tag],
  migrations: [
    defineMigration({
      name: '0001-init',
      up: 'create table "clash_tags" ("id" uuid not null, "name" text not null unique, primary key ("id"));',
      down: 'drop table if exists "clash_tags" cascade;',
    }),
  ],
  routes: [
    handle(addTag, async ({ body }, ctx) => {
      ctx.em.create(Tag, { name: body.name });
      await flushOrConflict(ctx.em, body.own ? 'clash.errors.taken' : undefined);
      return { ok: true };
    }),
  ],
  catalog: {
    en: { 'clash.errors.taken': 'That name is taken.' },
    es: { 'clash.errors.taken': 'Ese nombre ya está en uso.' },
  },
});

describe('flushOrConflict', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [clash] });
  });
  afterAll(async () => t?.close());

  const add = (name: string, own = false, language = 'en') =>
    t.server.inject({
      method: 'POST',
      url: '/v1/tags',
      payload: { name, own },
      headers: { ...actAs({ kind: 'member', id: 'm1' }), 'accept-language': language },
    });

  it('saves the row when no index refuses it', async () => {
    expect((await add('first')).statusCode).toBe(200);
  });

  it('answers a clash with a unique index as 409 conflict, with the core sentence', async () => {
    const second = await add('first');
    expect(second.statusCode).toBe(409);
    expect(second.json()).toMatchObject({
      code: 'conflict',
      messageKey: 'core.errors.conflict',
    });
  });

  it("answers with the module's own sentence in the reader's language when it gives a key", async () => {
    const own = await add('first', true, 'es');
    expect(own.statusCode).toBe(409);
    expect(own.json()).toMatchObject({
      code: 'conflict',
      messageKey: 'clash.errors.taken',
      message: 'Ese nombre ya está en uso.',
    });
  });

  it('lets any other failure through as it is', async () => {
    const failing = (error: unknown) => ({
      flush: async () => {
        throw error;
      },
    });
    const other = new Error('boom');
    await expect(flushOrConflict(failing(other))).rejects.toBe(other);
    await expect(flushOrConflict(failing({ code: '23502' }))).rejects.not.toBeInstanceOf(AppError);
    await expect(flushOrConflict(failing('text'))).rejects.toBe('text');
    await expect(flushOrConflict(failing(null))).rejects.toBeNull();
  });
});

describe('an AppError from a second copy of @buffcore/server', () => {
  let t: TestApp;
  let copy: typeof import('./errors.ts');
  beforeAll(async () => {
    vi.resetModules();
    copy = await import('./errors.ts');
    const { forbidden, notFound } = copy;
    const refuse = route({ name: 'get_refuse', method: 'GET', path: '/v1/refuse', response: ok });
    const missing = route({
      name: 'get_missing',
      method: 'GET',
      path: '/v1/missing',
      response: ok,
    });
    const other = defineModule({
      key: 'other',
      description: 'A module whose errors come from another copy of the server package.',
      routes: [
        handle(refuse, async () => {
          throw forbidden();
        }),
        handle(missing, async () => {
          throw notFound();
        }),
      ],
    });
    t = await createTestApp({ modules: [other] });
  });
  afterAll(async () => t?.close());

  it('is a different class, still known by its brand', () => {
    const error = new copy.AppError('forbidden');
    expect(copy.AppError).not.toBe(AppError);
    expect(error).not.toBeInstanceOf(AppError);
    expect(isAppError(error)).toBe(true);
    expect(isAppError(new Error('forbidden'))).toBe(false);
    expect(isAppError(null)).toBe(false);
  });

  it('answers its status, not 500', async () => {
    const as = actAs({ kind: 'member', id: 'm1' });
    expect((await t.server.inject({ url: '/v1/refuse', headers: as })).statusCode).toBe(403);
    expect((await t.server.inject({ url: '/v1/missing', headers: as })).statusCode).toBe(404);
  });
});
