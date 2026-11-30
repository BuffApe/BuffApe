// Events about a subject (the kernel contract, §6): `emit` writes through the caller's `ctx.em`,
// so an event and its subscribers' deliveries commit with the write that caused it or not at all;
// what doesn't match its declaration is refused; the apps' own events keep their profile as the
// subject and their device as a prop; and the migration from profile and device columns
// round-trips with the data.
import { migrateDown, migrateUp, uuidv7 } from '@buffcore/db';
import { defineModule } from '@buffcore/server';
import { createTestApp, queuedJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import events from './manifest.ts';
import { emit } from './service.ts';

const shelf = defineModule({
  key: 'shelf',
  description: 'Books on a shelf, with two subscribers to one event.',
  events: { book_added: { subject: 'book', props: { pages: 'number' } } },
  jobs: [
    { name: 'shelf.index', on: 'book_added', run: async () => undefined },
    { name: 'shelf.tell', on: 'book_added', run: async () => undefined },
  ],
});

describe('events', () => {
  let t: TestApp;
  const sql = <T>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<T[]>(query, params);

  beforeAll(async () => {
    t = await createTestApp({ modules: [events, shelf] });
  });
  afterAll(() => t.close());

  it('commits an event and its deliveries with the write that caused it, or neither', async () => {
    const ctx = t.app.ctx();
    const book = { type: 'book', id: uuidv7() };
    await ctx.em
      .transactional(async (em) => {
        await emit({ ...ctx, em }, 'book_added', { subject: book, props: { pages: 12 } });
        throw new Error('the shelf broke');
      })
      .catch(() => undefined);
    expect(await sql('select id from events')).toEqual([]);
    expect(await queuedJobs(t.app)).toEqual([]);

    await ctx.em.transactional((em) =>
      emit({ ...ctx, em }, 'book_added', { subject: book, props: { pages: 12 } }),
    );
    const [event] = await sql<{ id: string; subject_type: string; subject_id: string }>(
      'select id, subject_type, subject_id from events',
    );
    expect(event).toMatchObject({ subject_type: 'book', subject_id: book.id });
    // One delivery per subscriber, keyed by the event, with the event as its payload. Both are
    // queued in the same millisecond, so their IDs (and the queue's order) may come either way.
    const jobs = (await queuedJobs(t.app)).sort((a, b) => a.name.localeCompare(b.name));
    expect(jobs.map((j) => [j.name, j.key])).toEqual([
      ['shelf.index', event?.id],
      ['shelf.tell', event?.id],
    ]);
    expect(jobs[0]?.payload).toEqual({
      id: event?.id,
      name: 'book_added',
      at: expect.any(String),
      subject: book,
      props: { pages: 12 },
    });
    await sql('delete from buffcore_jobs');
  });

  it('refuses an event not declared, with other props, or about another type', async () => {
    const ctx = t.app.ctx();
    const book = { type: 'book', id: uuidv7() };
    await expect(emit(ctx, 'book_lost')).rejects.toThrow(/not declared/);
    await expect(emit(ctx, 'book_added', { props: { pages: 'many' } })).rejects.toThrow(
      /props don't match/,
    );
    await expect(
      emit(ctx, 'book_added', { subject: { type: 'shelf', id: book.id } }),
    ).rejects.toThrow(/subject or props/);
  });

  it("keeps an app's profile as the subject and its device as a prop, delivered once", async () => {
    const [id, profileId, deviceId] = [uuidv7(), uuidv7(), uuidv7()];
    const app = { surface: 'app', version: '1.0.0', platform: 'web', locale: 'en' };
    const batch = [
      { id, name: 'app_opened', at: new Date().toISOString(), app, profileId, deviceId },
    ];
    for (let i = 0; i < 2; i++)
      await t.server.inject({ method: 'POST', url: '/v1/events', payload: { events: batch } });
    expect(
      await sql('select subject_type, subject_id, props from events where id = ?', [id]),
    ).toEqual([{ subject_type: 'profile', subject_id: profileId, props: { deviceId } }]);
  });

  it('moves profile and device columns into the subject and props, and back', async () => {
    const em = t.app.orm.em.fork();
    const sets = t.app.migrationSets();
    expect(await migrateDown(em, sets)).toBe('events/0002-subjects');
    const [profileId, deviceId, id] = [uuidv7(), uuidv7(), uuidv7()];
    await em.execute(
      `insert into events (id, name, at, received_at, actor_kind, actor_id, profile_id, device_id,
         surface, app_version, platform, locale, props)
       values (?, 'app_opened', now(), now(), 'device', ?, ?, ?, 'app', '1', 'ios', 'en', '{"n":1}')`,
      [id, deviceId, profileId, deviceId],
    );
    expect(await migrateUp(em, sets)).toEqual(['events/0002-subjects']);
    const row = (q: string) => sql<Record<string, unknown>>(`${q} from events where id = ?`, [id]);
    expect(await row('select subject_type, subject_id, props')).toEqual([
      { subject_type: 'profile', subject_id: profileId, props: { n: 1, deviceId } },
    ]);
    expect(await migrateDown(em, sets)).toBe('events/0002-subjects');
    expect(await row('select profile_id, device_id, props')).toEqual([
      { profile_id: profileId, device_id: deviceId, props: { n: 1 } },
    ]);
    expect(await migrateUp(em, sets)).toEqual(['events/0002-subjects']);
  });
});
