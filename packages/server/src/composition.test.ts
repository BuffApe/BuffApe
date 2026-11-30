// `resolveComposition` (F2.1, the kernel contract §4): every start failure names the package and
// what to do; the order follows requires; the index answers routes, jobs, events and "is X on"
// without scanning the package list.

import { ok, type RouteDef, route } from '@buffcore/contracts';
import { defineEntity, p, primaryId } from '@buffcore/db';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { App } from './app.ts';
import { has, resolveComposition } from './composition.ts';
import { grantAdded } from './composition-extensions.ts';
import { findRoute, reachableRoutes } from './doors.ts';
import { declaredJobs } from './jobs.ts';
import { defineModule, handle, type ModuleManifest } from './module.ts';
import { registry } from './registry.ts';
import { BUFFCORE_VERSION, inRange } from './version.ts';

const m = (key: string, more: Partial<ModuleManifest> = {}): ModuleManifest =>
  defineModule({ key, description: `The ${key} package.`, ...more });
const start =
  (...modules: ModuleManifest[]) =>
  () =>
    resolveComposition({ modules });
const keysOf = (modules: readonly ModuleManifest[]) => modules.map((x) => x.key);

const table = (name: string) =>
  defineEntity({ name: `T${name}`, tableName: name, properties: { id: primaryId(), n: p.text() } });
const listThings = route({ method: 'GET', path: '/v1/things', response: ok, name: 'list_things' });
const job = (name: string) => ({ name, run: async () => undefined });

describe('a composition that fails at start', () => {
  it('names a package listed twice', () => {
    expect(start(m('a'), m('a'))).toThrow(
      'Module "a" is listed twice in the composition: list it once.',
    );
  });

  it('names a missing package and what to add', () => {
    expect(start(m('tutor', { requires: { modules: ['realtime'] } }))).toThrow(
      'Module "tutor" needs "realtime", which isn\'t in the composition: add "realtime"',
    );
  });

  it('names a package made for other BuffCore releases', () => {
    expect(start(m('later', { requires: { buffcore: '>=9.0.0 <10.0.0' } }))).toThrow(
      `Module "later" needs BuffCore >=9.0.0 <10.0.0; this is ${BUFFCORE_VERSION}: use a release of BuffCore in its range`,
    );
    expect(start(m('older', { requires: { buffcore: '<0.1.0' } }))).toThrow(
      'Module "older" needs BuffCore <0.1.0',
    );
    expect(start(m('odd', { requires: { buffcore: '^0.6' } }))).toThrow(
      '"^0.6" isn\'t a version range, e.g. ">=0.7.0 <0.8.0"',
    );
    expect(start(m('fits', { requires: { buffcore: `>=0.6.0 <99.0.0` } }))).not.toThrow();
  });

  it('names the cycle when packages require each other', () => {
    const a = m('a', { requires: { modules: ['b'] } });
    const b = m('b', { requires: { modules: ['c'] } });
    const c = m('c', { requires: { modules: ['a'] } });
    expect(start(m('first'), a, b, c)).toThrow(
      'Modules require each other in a cycle: a → b → c → a. Remove one of these requires.',
    );
  });

  it('names both owners of a table, route path, event, job or registry entry', () => {
    const things = registry<string>('things.list');
    const cases: [ModuleManifest, ModuleManifest, string][] = [
      [
        m('a', { entities: [table('notes')] }),
        m('b', { entities: [table('notes')] }),
        'Table "notes" is declared by "a" and "b". A table has one owner',
      ],
      [
        m('a', { routes: [handle(listThings, async () => ({ ok: true }))] }),
        m('b', {
          routes: [
            handle(
              route({ name: 'get_things', method: 'GET', path: '/v1/things', response: ok }),
              async () => ({
                ok: true,
              }),
            ),
          ],
        }),
        'Route "GET /v1/things" is declared by "a" and "b"',
      ],
      [
        m('a', { events: { note_created: {} } }),
        m('b', { events: { note_created: {} } }),
        'Event "note_created" is declared by "a" and "b"',
      ],
      [
        m('a', { jobs: [job('notes.ready')] }),
        m('b', { jobs: [job('notes.ready')] }),
        'Job "notes.ready" is declared by "a" and "b"',
      ],
      [
        m('a', { contributes: [things.add({ x: '1' })] }),
        m('b', { contributes: [things.add({ x: '2' })] }),
        '"x" in "things.list" is added by "a" and "b": rename one.',
      ],
      [
        m('a', { purposes: [{ key: 'a.p', class: 'c', kind: 'call' }] }),
        m('b', { purposes: [{ key: 'a.p', class: 'c', kind: 'call' }] }),
        '"a.p" in "ai.purposes" is added by "a" and "b"',
      ],
    ];
    for (const [one, two, message] of cases)
      expect(start(m('things'), m('ai'), one, two)).toThrow(message);
    // Within one package, too.
    const purpose = { key: 'a.p', class: 'c', kind: 'call' } as const;
    expect(start(m('a', { purposes: [purpose, purpose] }))).toThrow(
      '"a.p" in "ai.purposes" is added twice by "a"',
    );
    expect(start(m('a', { jobs: [job('a.x'), job('a.x')] }))).toThrow(
      'Job "a.x" is declared twice by "a"',
    );
    // Path parameters don't make two paths: Fastify can't tell them apart.
    const byId = (key: string, param: string) =>
      m(key, {
        routes: [
          handle(
            route({ name: 'get_x', method: 'GET', path: `/v1/x/:${param}`, response: ok }),
            async () => ({
              ok: true,
            }),
          ),
        ],
      });
    expect(start(byId('a', 'id'), byId('b', 'key'))).toThrow(
      'Route "GET /v1/x/:" is declared by "a" and "b"',
    );
  });

  it('names an event declared without subject and props, and a job that cannot run', () => {
    expect(start(m('a', { events: { note_created: { titled: 'boolean' } as never } }))).toThrow(
      `Event "note_created" of "a" declares "titled": an event declares its subject and props, as { note_created: { subject: 'note', props: { titled: … } } }.`,
    );
    expect(start(m('a', { jobs: [{ ...job('a.x'), every: 'at three' }] }))).toThrow(
      `Job "a.x" of "a" runs every "at three", which isn't a cron pattern`,
    );
    expect(start(m('a', { jobs: [{ ...job('a.x'), tries: 0 }] }))).toThrow(
      'Job "a.x" of "a" has tries 0: a whole number, 1 or more.',
    );
    expect(start(m('a', { jobs: [{ ...job('a.x'), on: 'b_done' }] }))).toThrow(
      'Job "a.x" of "a" runs on "b_done", which no composed package declares',
    );
  });

  it('names a route problem before a settings problem, as before settings derived events', () => {
    const unnamed = { method: 'POST', path: '/v1/things', response: ok } as unknown as RouteDef;
    const things = m('things', {
      routes: [handle(unnamed, async () => ({ ok: true }))],
      settings: z.object({ limit: z.number() }),
    });
    expect(start(things)).toThrow('Module "things": POST /v1/things needs a name');
  });

  it('checks the events an extension derives from its settings for its key', () => {
    const paid = m('paid', {
      extension: { reads: [], hosts: [] },
      eventsFromSettings: () => ({ item_paid: {} }),
    });
    expect(() =>
      resolveComposition({
        modules: [paid],
        product: { extensions: { paid: { package: '@x/paid' } } },
      }),
    ).toThrow('event "item_paid" must start with "paid."');
  });

  it('keeps a cloud-added package that derives events granted (its manifest is not copied)', () => {
    const paid = grantAdded(
      m('paid', {
        extension: { reads: [], hosts: [] },
        eventsFromSettings: () => ({ 'paid.item_paid': {} }),
      }),
      { package: '@x/paid' },
    );
    const resolved = resolveComposition({ modules: [paid] });
    expect(resolved.extensions.get('paid')?.added).toBe(true);
    expect(resolved.events.has('paid.item_paid')).toBe(true);
  });

  it('keeps route names checked, as before', () => {
    // Written without the type (plain JavaScript, a cast), a route may still come without one.
    const unnamed = {
      method: 'POST',
      path: '/v1/things',
      response: ok,
      action: { risk: 'low' },
    } as unknown as RouteDef;
    expect(start(m('a', { routes: [handle(unnamed, async () => ({ ok: true }))] }))).toThrow(
      'Module "a": POST /v1/things needs a name',
    );
  });
});

describe('a composition that starts', () => {
  it('derives event declarations once per composition from validated settings without sharing values', () => {
    let calls = 0;
    const source = m('typed', {
      settings: z.object({ kinds: z.array(z.string()).default(['default']) }),
      eventsFromSettings: (settings) => {
        calls++;
        return { item_paid: { props: { kind: (settings as { kinds: string[] }).kinds } } };
      },
    });
    const first = resolveComposition({
      modules: [source],
      settings: { typed: { kinds: ['seat'] } },
    });
    const second = resolveComposition({ modules: [source] });
    expect(calls).toBe(2);
    expect(first.events.get('item_paid')?.props?.kind).toEqual(['seat']);
    expect(second.events.get('item_paid')?.props?.kind).toEqual(['default']);
    // The manifest itself, not a copy: features find their configuration by it.
    expect(first.byKey.get('typed')).toBe(source);
    expect(first.moduleEvents.get('typed')?.item_paid).toEqual(first.events.get('item_paid'));
    expect(source.events).toBeUndefined();
    expect(() =>
      resolveComposition({ modules: [source], settings: { typed: { kinds: 7 } } }),
    ).toThrow('settings');
    expect(calls).toBe(2);
    expect(() =>
      resolveComposition({ modules: [source, m('other', { events: { item_paid: {} } })] }),
    ).toThrow('declared');
  });

  it('orders packages after what they require, otherwise as listed', () => {
    const notes = m('notes', { requires: { modules: ['realtime'] } });
    const realtime = m('realtime', { requires: { modules: ['identity'] } });
    const { modules } = resolveComposition({
      modules: [m('identity'), notes, m('audit'), realtime],
    });
    expect(keysOf(modules)).toEqual(['identity', 'audit', 'realtime', 'notes']);
    const listed = [m('a'), m('b'), m('c', { scope: 'app' }), m('d')];
    expect(keysOf(resolveComposition({ modules: listed }).modules)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('indexes routes by key and schema, jobs, events, and answers "is X on"', () => {
    const things = m('things', {
      routes: [handle(listThings, async () => ({ ok: true }))],
      jobs: [job('things.sweep'), { ...job('things.on_made'), on: 'thing_made' }],
      events: { thing_made: { subject: 'thing', props: { by: 'id' } } },
    });
    const app = { composition: resolveComposition({ modules: [m('identity'), things] }) } as App;
    expect(findRoute(app, 'things.list_things')).toMatchObject({
      module: 'things',
      route: listThings,
    });
    expect(findRoute(app, listThings)?.module).toBe('things');
    expect(findRoute(app, 'things.nothing')).toBeUndefined();
    expect([...declaredJobs(app).keys()]).toEqual(['things.sweep', 'things.on_made']);
    // Subscribers, by the event they run on.
    expect(app.composition.subscribers.get('thing_made')?.map((j) => j.name)).toEqual([
      'things.on_made',
    ]);
    expect(app.composition.events.get('thing_made')).toEqual({
      subject: 'thing',
      props: { by: 'id' },
    });
    expect([has(app, 'things'), has(app, 'realtime')]).toEqual([true, false]);
    const owner = { kind: 'operator', id: 'o', roles: ['owner'] } as const;
    expect(reachableRoutes({ ...app, product: {} } as App, owner).map((r) => r.module)).toEqual([
      'things',
    ]);
  });

  it('reads a range, or a bare version as a minimum', () => {
    expect(inRange('0.6.0', '0.5.0')).toBe(true);
    expect(inRange('0.6.0', '0.7.0')).toBe(false);
    expect(inRange('0.6.0', '>=0.6.0 <0.7.0')).toBe(true);
    expect(inRange('0.7.0', '>=0.6.0 <0.7.0')).toBe(false);
    expect(inRange('0.6.0', '>0.6.0')).toBe(false);
    expect(inRange('0.6.0', '<=0.6.0')).toBe(true);
    expect(inRange('0.6.0', '=0.6.0')).toBe(true);
    expect(inRange('0.7.3-stranger.20261023', '>=0.7.3 <0.8.0')).toBe(true);
  });
});
