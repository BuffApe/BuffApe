import { defineProduct } from '@buffcore/config';
import { ok, type RouteDef, route } from '@buffcore/contracts';
import { describe, expect, it } from 'vitest';
import { BUFFCORE_VERSION, createApp } from './app.ts';
import { defineModule, handle } from './module.ts';
import { routeNameProblems } from './route-names.ts';
import { testEnv } from './testing.ts';

const write = { method: 'POST', response: ok, roles: ['owner'] } as const;
const things = (...routes: RouteDef[]) =>
  defineModule({
    key: 'things',
    description: 'Routes to name.',
    routes: routes.map((r) => handle(r, async () => ({ ok: true }) as never)),
  });
const problems = (...routes: RouteDef[]) => routeNameProblems(things(...routes));

/** Every route has a name (CONNECT.md): its key is `<module>.<name>`, the MCP tool `<module>_<name>`. */
describe('route names', () => {
  it('refuses to start an app with a route that has no name', async () => {
    const product = defineProduct({
      name: 'test',
      buffcore: BUFFCORE_VERSION,
      platforms: ['web'],
      locales: ['en'],
      features: [],
    });
    // Written without the type (plain JavaScript, a cast), a route may still come without one.
    const unnamed = { ...write, path: '/v1/admin/things' } as unknown as RouteDef;
    await expect(
      createApp({ product, env: testEnv(), modules: [things(unnamed)] }),
    ).rejects.toThrow('Module "things": POST /v1/admin/things needs a name, e.g. "publish_set"');
  });

  it('needs a name on every route: a read, an action, one offered to machines', () => {
    const read = { method: 'GET', path: '/v1/admin/things', response: ok } as const;
    const unnamed = (def: object) => def as unknown as RouteDef;
    expect(problems(unnamed(read))).toEqual([
      'Module "things": GET /v1/admin/things needs a name, e.g. "publish_set"',
    ]);
    expect(problems(unnamed({ ...read, mcp: true }))).toEqual([
      'Module "things": GET /v1/admin/things needs a name, e.g. "publish_set"',
    ]);
    expect(problems(route({ ...read, name: 'list_things' }))).toEqual([]);
    expect(problems(route({ ...read, mcp: true, name: 'list_things' }))).toEqual([]);
    expect(
      problems(route({ ...write, path: '/v1/admin/things', name: 'add', action: { risk: 'low' } })),
    ).toEqual([]);
  });

  it('takes snake_case names, each once in a module', () => {
    const named = (path: `/v1/${string}`, name: string) =>
      route({ ...write, path, name, action: { risk: 'low' } });
    expect(problems(named('/v1/a', 'archiveThing'), named('/v1/b', 'archive-thing'))).toEqual([
      'Module "things": POST /v1/a: the name "archiveThing" must be snake_case',
      'Module "things": POST /v1/b: the name "archive-thing" must be snake_case',
    ]);
    expect(problems(named('/v1/a', 'archive_thing'), named('/v1/b', 'archive_thing'))).toEqual([
      'Module "things": POST /v1/b: the name "archive_thing" is taken in this module',
    ]);
  });

  it('refuses a write offered to machines that is not an action', () => {
    const offered = route({ ...write, path: '/v1/admin/things', name: 'add', mcp: true });
    expect(problems(offered)).toEqual([
      'Module "things": POST /v1/admin/things is offered to machines: a write must be an action',
    ]);
  });

  it('refuses the machine audit opt-out on an action', () => {
    const action = route({
      ...write,
      path: '/v1/admin/things',
      name: 'add',
      audit: 'none-for-machines',
      action: { risk: 'low' },
    });
    expect(problems(action)).toEqual([
      'Module "things": POST /v1/admin/things: none-for-machines is not allowed on an action',
    ]);
  });

  it('refuses the machine audit opt-out when a route carries sensitive kinds', () => {
    const report = route({
      ...write,
      path: '/v1/reports',
      name: 'report',
      audit: 'none-for-machines',
      carries: ['contact'],
    });
    expect(problems(report)).toEqual([
      'Module "things": POST /v1/reports: none-for-machines is not allowed with sensitive kinds: contact',
    ]);
    expect(problems({ ...report, carries: [] })).toEqual([]);
    expect(problems({ ...report, carries: undefined })).toEqual([]);
  });

  it('refuses to start an app whose machine-audit opt-out is on an action or a sensitive route', async () => {
    const product = defineProduct({
      name: 'test',
      buffcore: BUFFCORE_VERSION,
      platforms: ['web'],
      locales: ['en'],
      features: [],
    });
    const start = (def: RouteDef) => createApp({ product, env: testEnv(), modules: [things(def)] });
    const opted = { ...write, audit: 'none-for-machines' } as const;
    await expect(
      start(route({ ...opted, path: '/v1/admin/things', name: 'add', action: { risk: 'low' } })),
    ).rejects.toThrow('none-for-machines is not allowed on an action');
    await expect(
      start(route({ ...opted, path: '/v1/reports', name: 'report', carries: ['contact'] })),
    ).rejects.toThrow('none-for-machines is not allowed with sensitive kinds: contact');
  });

  it('refuses auditOnce off a sensitive read, on an action, or with a bad window', () => {
    const once = (def: RouteDef, seconds?: number) =>
      routeNameProblems(
        defineModule({
          key: 'things',
          description: 'Routes to name.',
          routes: [
            handle(def, async () => ({ ok: true }) as never, {
              auditOnce: { key: () => 'k', ...(seconds === undefined ? {} : { seconds }) },
            }),
          ],
        }),
      );
    const read = route({
      method: 'GET',
      path: '/v1/admin/things',
      response: ok,
      roles: ['support'],
      name: 'read',
      audit: 'sensitive-read',
    });
    expect(once(read)).toEqual([]);
    expect(once(read, 60)).toEqual([]);
    expect(once({ ...read, audit: undefined })).toEqual([
      'Module "things": GET /v1/admin/things: auditOnce needs a sensitive-read and no action',
    ]);
    expect(once({ ...read, method: 'POST', action: { risk: 'low' } })).toEqual([
      'Module "things": POST /v1/admin/things: auditOnce needs a sensitive-read and no action',
    ]);
    expect(once(read, 0)).toEqual([
      'Module "things": GET /v1/admin/things: auditOnce seconds must be a whole number above 0',
    ]);
  });
});
