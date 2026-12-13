import { describe, expect, it } from 'vitest';
import { collect, merge } from './collect.ts';
import { sqliteStore } from './sqlite.ts';
import { EVENTS_TABLE, FORGOTTEN_TABLE, forget, MERGES_TABLE, run, setup } from './store.ts';

const id = (n: number) => `bbbbbbbb-0000-4000-8000-00000000000${n}`;
const at = '2026-12-12T10:00:00Z';
const merged = { name: 'change_merged', at, props: { surface: 'terminal', files: '5-20' } };
const body = (extra: Record<string, unknown> = {}) => ({
  install: { id: id(1), since: '2026-11-01T00:00:00.000Z' },
  session: id(9),
  version: '0.8.54',
  events: [merged, { ...merged, name: 'page_viewed' }],
  ...extra,
});

async function store() {
  const s = sqliteStore();
  await setup(s);
  return s;
}

describe('collect', () => {
  it("answers contract 3's counts and writes one row per kept event", async () => {
    const s = await store();
    const now = new Date('2026-12-12T11:00:00Z');
    expect(await collect(s, body({ project: id(8) }), now)).toEqual({ accepted: 1, dropped: 1 });
    expect(await run(s, `select * from ${EVENTS_TABLE}`)).toEqual([
      {
        install: id(1),
        session: id(9),
        project: id(8),
        version: '0.8.54',
        name: 'change_merged',
        at: '2026-12-12T10:00:00.000Z',
        props: JSON.stringify(merged.props),
        received: '2026-12-12T11:00:00.000Z',
      },
    ]);
  });

  it('keeps nothing, and never throws, when the envelope is malformed', async () => {
    const s = await store();
    for (const bad of [
      body({ install: { id: 'me@example.com', since: at } }),
      body({ session: 'my laptop' }),
      body({ project: '/home/me/app' }),
      body({ version: 'latest' }),
    ])
      expect(await collect(s, bad)).toEqual({ accepted: 0, dropped: 2 });
    expect(await collect(s, null)).toEqual({ accepted: 0, dropped: 0 });
    expect(await collect(s, body({ events: 'x' }))).toEqual({ accepted: 0, dropped: 0 });
    expect(await run(s, `select * from ${EVENTS_TABLE}`)).toEqual([]);
  });

  it('drops a whole batch that arrives under an ID already forgotten, and keeps the others', async () => {
    const s = await store();
    const now = new Date('2026-12-12T11:00:00Z');
    await forget(s, id(1), now);
    await forget(s, id(1));
    expect(await run(s, `select * from ${FORGOTTEN_TABLE}`)).toEqual([
      { id: id(1), at: '2026-12-12T11:00:00.000Z' },
    ]);
    expect(await collect(s, body())).toEqual({ accepted: 0, dropped: 2 });
    expect(await run(s, `select * from ${EVENTS_TABLE}`)).toEqual([]);
    const other = { id: id(2), since: '2026-11-01T00:00:00.000Z' };
    expect(await collect(s, body({ install: other }))).toEqual({ accepted: 1, dropped: 1 });
  });

  it('records install_merged as a merge, but not a merge into itself', async () => {
    const s = await store();
    const event = (from: string) => ({
      name: 'install_merged',
      at,
      props: { surface: 'studio', from },
    });
    await collect(s, body({ events: [event(id(2)), event(id(1))] }));
    expect(await run(s, `select from_id, to_id, at from ${MERGES_TABLE}`)).toEqual([
      { from_id: id(2), to_id: id(1), at: '2026-12-12T10:00:00.000Z' },
    ]);
  });
});

describe('merge', () => {
  it('follows a chain to its end, and never makes a loop', async () => {
    const s = await store();
    await merge(s, id(1), id(2), at);
    await merge(s, id(2), id(3), at);
    await merge(s, id(4), id(1), at);
    await merge(s, id(3), id(1), at);
    const rows = await run(s, `select from_id, to_id from ${MERGES_TABLE} order by from_id`);
    expect(rows).toEqual([
      { from_id: id(1), to_id: id(3) },
      { from_id: id(2), to_id: id(3) },
      { from_id: id(4), to_id: id(3) },
    ]);
  });
});
