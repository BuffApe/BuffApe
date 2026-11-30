// Operations › Status's lines from modules and extensions (BR3): every check run on read, in
// parallel, grouped by module and worst first; a check that throws, answers out of shape or takes
// over 2 seconds is Unknown, never healthy; an extension's runs as the extension, under its key;
// the route and the MCP tool `get_status` carry the lines. Made-up modules only.
import { defineProduct } from '@buffcore/config';
import { type CheckItem, getStatus, type OpsStatus } from '@buffcore/contracts/ops';
import {
  BUFFCORE_VERSION,
  type Ctx,
  defineExtension,
  defineModule,
  type FastifyInstance,
  resolveComposition,
} from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { callTool } from '../connect/mcp-tools.ts';
import { closeAuth } from '../identity/auth.ts';
import { buffcoreModules } from '../index.ts';
import { CHECK_TIMEOUT_MS, moduleLines, statusChecks } from './checks.ts';
import { opsStatus } from './status.ts';

const OWNER = { kind: 'operator', id: '01928c6e-0000-7000-8000-00000000000a', roles: ['owner'] };

/** What the made-up checks do on this read. */
const now = {
  slow: false,
  broken: false,
  odd: false,
  extension: undefined as string | undefined,
  /** What the made-up fleet watches: nothing, until a test says. */
  fleet: [] as unknown[],
  /** How the made-up fleet's check fails on this read. */
  fleetFails: null as 'throw' | 'slow' | null,
};

const tickets = defineModule({
  key: 'tickets',
  description: 'A made-up help desk with a queue and an importer.',
  contributes: [
    statusChecks.add({
      'tickets.queue': {
        name: 'tickets.status.queue',
        check: async (ctx) => ({
          state: 'healthy',
          value: ctx.t('tickets.status.waiting', { count: 12 }),
          lastSeenAt: new Date().toISOString(),
        }),
        screen: '/tickets',
      },
      'tickets.import': {
        name: 'tickets.status.import',
        check: async () => {
          if (now.broken) throw new Error('import failed for mia@example.test');
          if (now.odd) return { state: 'green' } as never;
          return { state: 'down', lastSeenAt: null };
        },
      },
    }),
  ],
  catalog: {
    en: {
      'tickets.name': 'Help desk',
      'tickets.status.queue': 'Queue',
      'tickets.status.waiting': '{count} waiting',
      'tickets.status.import': 'Importer',
    },
    es: {
      'tickets.name': 'Mesa de ayuda',
      'tickets.status.queue': 'Cola',
      'tickets.status.waiting': '{count} en espera',
      'tickets.status.import': 'Importador',
    },
  },
});

const search = defineModule({
  key: 'search',
  description: 'A made-up search index, with no name of its own.',
  contributes: [
    statusChecks.add({
      'search.index': {
        name: 'search.status.index',
        check: async () => {
          if (now.slow) await new Promise(() => {});
          return { state: 'off' };
        },
      },
    }),
  ],
});

const fleet = defineModule({
  key: 'fleet',
  description: 'A made-up fleet of machines that come and go.',
  contributes: [
    statusChecks.add({
      'fleet.machines': {
        name: 'fleet.status.machines',
        check: async () => {
          if (now.fleetFails === 'throw') throw new Error('fleet failed for mia@example.test');
          if (now.fleetFails === 'slow') await new Promise(() => {});
          return now.fleet as CheckItem[];
        },
        screen: '/fleet',
      },
    }),
  ],
  catalog: { en: { 'fleet.name': 'Fleet' }, es: { 'fleet.name': 'Flota' } },
});

const meter = defineExtension({
  key: 'meter',
  description: 'A made-up extension that reads a meter.',
  contributes: [
    statusChecks.add({
      'meter.flow': {
        name: 'meter.status.flow',
        check: async (ctx: Ctx) => {
          now.extension = ctx.extension;
          return { state: 'degraded', value: '3 of 4 meters' };
        },
      },
    }),
  ],
});

const product = defineProduct({
  name: 'test',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
  extensions: { meter: { package: '@acme/meter' } },
});

describe('status lines from modules and extensions', () => {
  let t: TestApp;
  const lines = (locale = 'en') => moduleLines(t.app.ctx({ locale }));

  beforeAll(async () => {
    t = await createTestApp({
      modules: [...buffcoreModules(product), tickets, search, fleet, meter],
      product,
    });
  });
  afterAll(async () => {
    if (t) await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(() => {
    Object.assign(now, {
      slow: false,
      broken: false,
      odd: false,
      extension: undefined,
      fleet: [],
      fleetFails: null,
    });
  });

  it('groups the lines by module, the worst first, each named in the reader’s language', async () => {
    const groups = await lines();
    expect(groups.map((g) => [g.key, g.name, g.lines.map((l) => [l.key, l.state])])).toEqual([
      [
        'tickets',
        'Help desk',
        [
          ['tickets.import', 'down'],
          ['tickets.queue', 'healthy'],
        ],
      ],
      ['meter', 'meter', [['meter.flow', 'degraded']]],
      ['search', 'search', [['search.index', 'off']]],
      ['fleet', 'Fleet', [['fleet.machines', 'off']]],
    ]);
    const queue = groups[0]?.lines[1];
    expect(queue).toMatchObject({ name: 'Queue', value: '12 waiting', screen: '/tickets' });
    expect(queue?.lastSeenAt).toEqual(expect.any(String));
    const es = await lines('es');
    expect(es[0]?.name).toBe('Mesa de ayuda');
    expect(es[0]?.lines[1]).toMatchObject({ name: 'Cola', value: '12 en espera' });
  });

  it('shows a check that throws as unknown, and logs it once, without its message', async () => {
    now.broken = true;
    const warn = vi.fn();
    const ctx = { ...t.app.ctx(), log: { ...t.app.ctx().log, warn } } as Ctx;
    for (let i = 0; i < 2; i++) {
      const tickets = (await moduleLines(ctx)).find((g) => g.key === 'tickets');
      expect(tickets?.lines.find((l) => l.key === 'tickets.import')?.state).toBe('unknown');
    }
    expect(warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(warn.mock.calls)).not.toContain('mia@example.test');
    expect(warn.mock.calls[0]?.[0]).toEqual({ check: 'tickets.import', error: 'Error' });
    // Once it answers again, its next failure is logged again.
    now.broken = false;
    await moduleLines(ctx);
    now.broken = true;
    await moduleLines(ctx);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('shows an answer out of shape as unknown, never healthy', async () => {
    now.odd = true;
    const tickets = (await lines()).find((g) => g.key === 'tickets');
    expect(tickets?.lines.find((l) => l.key === 'tickets.import')?.state).toBe('unknown');
  });

  it('shows a check that takes over 2 seconds as unknown, and the others as they answered', async () => {
    now.slow = true;
    // The check never answers: the clock is the thing under test, so it is a fake one.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let groups: Awaited<ReturnType<typeof lines>>;
    try {
      const pending = lines();
      await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0));
      await vi.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS);
      groups = await pending;
    } finally {
      vi.useRealTimers();
    }
    const index = groups.find((g) => g.key === 'search')?.lines[0];
    expect(index).toEqual({ key: 'search.index', name: 'search.status.index', state: 'unknown' });
    // Unknown comes after down and degraded, before healthy and off.
    expect(groups.map((g) => g.key)).toEqual(['tickets', 'meter', 'search', 'fleet']);
    expect(groups.find((g) => g.key === 'tickets')?.lines[0]?.state).toBe('down');
  });

  describe('a check that answers a list', () => {
    const machine = (key: string, name: string, state: CheckItem['state'], more = {}) => ({
      key,
      name,
      state,
      ...more,
    });
    const fleetOf = async () => (await lines()).find((g) => g.key === 'fleet');

    it('gives one line per item, the worst first, keys and names as given, screens inherited', async () => {
      now.fleet = [
        machine('b2', 'Bravo', 'healthy', { value: '3 s', lastSeenAt: '2026-10-30T10:00:00.000Z' }),
        machine('a1', 'Alpha', 'down', { lastSeenAt: null }),
        machine('c3', 'Charlie', 'healthy', { screen: '/fleet/c3' }),
      ];
      const group = await fleetOf();
      expect(group?.lines).toEqual([
        {
          key: 'fleet.machines.a1',
          name: 'Alpha',
          state: 'down',
          lastSeenAt: null,
          screen: '/fleet',
        },
        {
          key: 'fleet.machines.b2',
          name: 'Bravo',
          state: 'healthy',
          value: '3 s',
          lastSeenAt: '2026-10-30T10:00:00.000Z',
          screen: '/fleet',
        },
        { key: 'fleet.machines.c3', name: 'Charlie', state: 'healthy', screen: '/fleet/c3' },
      ]);
    });

    it('shows the 50 worst and one "and N more" line with the worst state of the rest', async () => {
      now.fleet = Array.from({ length: 53 }, (_, i) =>
        machine(
          `m${i}`,
          `Machine ${String(i).padStart(2, '0')}`,
          i < 50 ? 'down' : i === 50 ? 'unknown' : 'healthy',
        ),
      );
      // Reverse the order the check answers in: it sorts, it doesn't trust the order.
      now.fleet.reverse();
      const group = await fleetOf();
      expect(group?.lines).toHaveLength(51);
      expect(group?.lines.slice(0, 50).every((l) => l.state === 'down')).toBe(true);
      expect(group?.lines[50]).toEqual({
        key: 'fleet.machines.more',
        name: 'and 3 more',
        state: 'unknown',
        screen: '/fleet',
      });
      const es = (await lines('es')).find((g) => g.key === 'fleet');
      expect(es?.lines[50]?.name).toBe('y 3 más');
    });

    it('shows an empty list as one off line under the check’s own name, with no value', async () => {
      now.fleet = [];
      expect((await fleetOf())?.lines).toEqual([
        { key: 'fleet.machines', name: 'fleet.status.machines', state: 'off', screen: '/fleet' },
      ]);
    });

    it('shows duplicate keys or an item out of shape as one unknown line under the check', async () => {
      const expected = [
        {
          key: 'fleet.machines',
          name: 'fleet.status.machines',
          state: 'unknown',
          screen: '/fleet',
        },
      ];
      now.fleet = [machine('a', 'One', 'healthy'), machine('a', 'Two', 'down')];
      expect((await fleetOf())?.lines).toEqual(expected);
      now.fleet = [machine('a', 'One', 'healthy'), { key: 'b', name: 'Two', state: 'green' }];
      expect((await fleetOf())?.lines).toEqual(expected);
      now.fleet = [machine('', 'One', 'healthy')];
      expect((await fleetOf())?.lines).toEqual(expected);
    });

    const unknownLine = [
      { key: 'fleet.machines', name: 'fleet.status.machines', state: 'unknown', screen: '/fleet' },
    ];

    it('shows a list check that throws as one unknown line under the check', async () => {
      now.fleet = [machine('a', 'One', 'healthy')];
      now.fleetFails = 'throw';
      expect((await fleetOf())?.lines).toEqual(unknownLine);
    });

    it('shows a list check that takes over 2 seconds as one unknown line under the check', async () => {
      now.fleet = [machine('a', 'One', 'healthy')];
      now.fleetFails = 'slow';
      expect((await fleetOf())?.lines).toEqual(unknownLine);
    });

    it('treats an item keyed "more" as out of shape, so it cannot clash with "and N more"', async () => {
      now.fleet = [machine('a', 'One', 'healthy'), machine('more', 'Two', 'down')];
      expect((await fleetOf())?.lines).toEqual(unknownLine);
    });

    it('puts items of the same state in name order', async () => {
      now.fleet = [
        machine('3', 'Charlie', 'degraded'),
        machine('1', 'Alpha', 'degraded'),
        machine('2', 'Bravo', 'degraded'),
      ];
      expect((await fleetOf())?.lines.map((l) => l.name)).toEqual(['Alpha', 'Bravo', 'Charlie']);
    });

    it('counts its items in the module’s place among the modules', async () => {
      now.fleet = [machine('a', 'One', 'healthy'), machine('b', 'Two', 'down')];
      const groups = await lines();
      const order = groups.map((g) => g.key);
      // Its down machine puts it with the down modules, before the degraded and the off ones.
      expect(order.indexOf('fleet')).toBeLessThan(order.indexOf('meter'));
      expect(order.indexOf('fleet')).toBeLessThan(order.indexOf('search'));
    });
  });

  it('runs an extension’s check as the extension, and takes its checks only under its key', async () => {
    await lines();
    expect(now.extension).toBe('meter');
    const stray = defineExtension({
      key: 'meter',
      description: 'A made-up extension with a check outside its key.',
      contributes: [
        statusChecks.add({
          flow: { name: 'meter.status.flow', check: async () => ({ state: 'off' }) },
        }),
      ],
    });
    expect(() => resolveComposition({ modules: [stray], product })).toThrow(
      /flow in "ops\.checks" must start with "meter\."/,
    );
  });

  it('answers the lines in the status route, in the MCP tool get_status, and to a job', async () => {
    const route = await t.server.inject({
      method: 'GET',
      url: '/v1/admin/ops/status',
      headers: actAs(OWNER as never),
    });
    expect(route.statusCode).toBe(200);
    const keys = (s: OpsStatus) => s.modules.map((m) => m.key);
    expect(keys(route.json<OpsStatus>())).toEqual(['tickets', 'meter', 'search', 'fleet']);

    // The MCP tool is the route, asked in-process as its caller (here, the test's operator).
    const fastify = {
      inject: (req: { headers: Record<string, string> }) =>
        t.server.inject({ ...req, headers: { ...req.headers, ...actAs(OWNER as never) } } as never),
    } as unknown as FastifyInstance;
    const caller = { ctx: t.app.ctx(), actor: OWNER as never, authorization: 'Bearer test' };
    const result = await callTool(fastify, caller, getStatus, {});
    expect(result.isError).toBeFalsy();
    const text = (result.content as { text: string }[])[0]?.text ?? '';
    const tool = JSON.parse(text) as OpsStatus;
    expect(tool.modules.find((m) => m.key === 'tickets')?.lines[1]).toMatchObject({
      key: 'tickets.queue',
      state: 'healthy',
      value: '12 waiting',
    });

    // Without a request: every line, in the product's first language.
    const job = await opsStatus({ app: t.app });
    expect(keys(job)).toEqual(['tickets', 'meter', 'search', 'fleet']);
    expect(job.modules[0]?.name).toBe('Help desk');
    expect(job.processes.length).toBeGreaterThan(0);
  });
});
