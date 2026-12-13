// One fixture, every metric, on both stores: SQLite always; Postgres when DATABASE_URL names one
// (the host's Linux run), in a schema of its own that is dropped afterwards.
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { collect } from './collect.ts';
import { type Measured, measure, rangeDays } from './measure.ts';
import type { Metric } from './metrics.ts';
import { sqliteStore } from './sqlite.ts';
import {
  EVENTS_TABLE,
  forget,
  MERGES_TABLE,
  postgresStore,
  run,
  type Store,
  setup,
} from './store.ts';

const id = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
const [A, B, C, D, S] = [1, 2, 3, 4, 9].map(id) as [string, string, string, string, string];
const range = { from: '2026-12-01T00:00:00Z', to: '2026-12-04T00:00:00Z' };

const ev = (name: string, at: string, props: Record<string, unknown> = {}, surface = 'studio') => ({
  name,
  at: `2026-${at}:00Z`,
  props: { surface, ...props },
});
const opened = (at: string) =>
  ev('studio_opened', at, {
    version: '0.8.54',
    system: 'linux',
    processor: 'x64',
    node: 24,
    agent: 'codex',
    level: 'guide',
  });
const created = (at: string, ok: boolean) =>
  ev('create_finished', at, { ok, seconds: '15-60' }, 'terminal');
const preview = (at: string, target = 'web') =>
  ev('preview_started', at, { ok: true, seconds: '5-15', target });
const deploy = (at: string) => ev('deploy_finished', at, { ok: true, first: true });

const batch = (install: string, events: unknown[]) => ({
  install: { id: install, since: '2026-11-01T00:00:00.000Z' },
  session: S,
  version: '0.8.54',
  events,
});

/** A few installs, D merged into A, events on several days and two outside the range. */
async function fill(store: Store) {
  await setup(store);
  await setup(store);
  await collect(store, batch(D, [opened('12-01T09:00'), created('12-01T09:30', false)]));
  await collect(
    store,
    batch(A, [opened('12-01T10:00'), preview('12-01T10:05'), deploy('12-01T10:10')]),
  );
  await collect(
    store,
    batch(A, [ev('install_merged', '12-02T08:00', { from: D }), opened('12-02T08:01')]),
  );
  await collect(
    store,
    batch(B, [opened('11-30T12:00'), opened('12-02T12:00'), created('12-02T12:10', true)]),
  );
  await collect(store, batch(B, [deploy('12-02T12:20'), opened('12-04T00:00')]));
  await collect(
    store,
    batch(C, [opened('12-03T09:00'), preview('12-03T09:05', 'ios'), created('12-03T09:10', true)]),
  );
}

const funnel: Metric = {
  kind: 'funnel',
  steps: ['create_finished', 'preview_started', 'deploy_finished'],
};
const expected: [Metric, Measured][] = [
  [
    { kind: 'count', event: 'studio_opened' },
    { kind: 'count', value: 5 },
  ],
  [{ kind: 'people' }, { kind: 'people', value: 3 }],
  [
    { kind: 'people', event: 'deploy_finished' },
    { kind: 'people', value: 2 },
  ],
  [
    { kind: 'breakdown', event: 'create_finished', by: 'ok' },
    {
      kind: 'breakdown',
      rows: [
        { value: 'true', count: 2 },
        { value: 'false', count: 1 },
      ],
    },
  ],
  [
    { kind: 'breakdown', event: 'preview_started', by: 'target' },
    {
      kind: 'breakdown',
      rows: [
        { value: 'ios', count: 1 },
        { value: 'web', count: 1 },
      ],
    },
  ],
  [
    { kind: 'breakdown', event: 'studio_opened', by: 'surface' },
    { kind: 'breakdown', rows: [{ value: 'studio', count: 5 }] },
  ],
  [
    funnel,
    {
      kind: 'funnel',
      steps: [
        { event: 'create_finished', people: 3 },
        { event: 'preview_started', people: 1 },
        { event: 'deploy_finished', people: 1 },
      ],
    },
  ],
  [
    { kind: 'trend', event: 'deploy_finished' },
    {
      kind: 'trend',
      days: [
        { day: '2026-12-01', value: 1 },
        { day: '2026-12-02', value: 1 },
        { day: '2026-12-03', value: 0 },
      ],
    },
  ],
  [
    { kind: 'trend', event: 'studio_opened' },
    {
      kind: 'trend',
      days: [
        { day: '2026-12-01', value: 2 },
        { day: '2026-12-02', value: 2 },
        { day: '2026-12-03', value: 1 },
      ],
    },
  ],
];

interface Opened {
  store: Store;
  end: () => Promise<void>;
}

async function postgres(url: string): Promise<Opened> {
  // The package has no driver; the test borrows the one `@buffcore/modules` depends on.
  const pg = createRequire(new URL('../../modules/package.json', import.meta.url))('pg');
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const schema = `analytics_test_${process.pid}_${Date.now()}`;
  await client.query(`create schema ${schema}`);
  await client.query(`set search_path to ${schema}`);
  return {
    store: postgresStore(client),
    end: async () => {
      await client.query(`drop schema ${schema} cascade`);
      await client.end();
    },
  };
}

const url = process.env.DATABASE_URL;
const stores: { name: string; skip: boolean; open: () => Promise<Opened> }[] = [
  {
    name: 'sqlite',
    skip: false,
    open: async () => ({ store: sqliteStore(), end: async () => {} }),
  },
  {
    name: url ? 'postgres' : 'postgres (skipped: DATABASE_URL names no Postgres)',
    skip: !url,
    open: () => postgres(url as string),
  },
];

for (const { name, skip, open } of stores)
  describe.skipIf(skip)(`every metric on ${name}`, () => {
    let opened: Opened;
    beforeAll(async () => {
      opened = await open();
      await fill(opened.store);
    });
    afterAll(async () => opened.end());

    it.each(expected)(`gives the fixture's answer: %j`, async (metric, answer) => {
      expect(await measure(opened.store, metric, range)).toEqual(answer);
    });

    it('forget removes one ID’s events, its merges and the merge event naming it', async () => {
      const { store } = opened;
      const count = async () =>
        Number((await run(store, `select count(*) as n from ${EVENTS_TABLE}`))[0]?.n);
      const raw = async () =>
        JSON.stringify([
          await run(store, `select * from ${EVENTS_TABLE}`),
          await run(store, `select * from ${MERGES_TABLE}`),
        ]);
      expect(await raw()).toContain(D);
      const before = await count();
      await forget(store, D);
      // No row in any table still holds D, in a column or inside the properties.
      expect(await raw()).not.toContain(D);
      // D's own two events and A's `install_merged { from: D }`; A's other events stay.
      expect(before - (await count())).toBe(3);
      expect(await run(store, `select * from ${MERGES_TABLE}`)).toEqual([]);
      expect(await measure(store, { kind: 'count', event: 'studio_opened' }, range)).toEqual({
        kind: 'count',
        value: 4,
      });
      expect(await measure(store, { kind: 'people' }, range)).toEqual({ kind: 'people', value: 3 });
      // A batch under D that was on its way when D was forgotten is dropped whole.
      expect(await collect(store, batch(D, [deploy('12-02T09:00')]))).toEqual({
        accepted: 0,
        dropped: 1,
      });
      expect(await raw()).not.toContain(D);
    });
  });

describe('rangeDays', () => {
  it('lists each UTC day the range touches', () => {
    expect(rangeDays({ from: '2026-12-01T06:00:00Z', to: '2026-12-03T00:00:00Z' })).toEqual([
      '2026-12-01',
      '2026-12-02',
    ]);
    expect(rangeDays({ from: new Date('2026-12-01'), to: new Date('2026-12-01') })).toEqual([]);
  });
});
