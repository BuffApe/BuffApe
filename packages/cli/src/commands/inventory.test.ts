import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ok, route } from '@buffcore/contracts';
import {
  type Composition,
  defineExtension,
  defineModule,
  handle,
  registry,
} from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import * as project from '../project.ts';
import { inventory, locate, printManifest, skippedLines } from './inventory.ts';

const composition = {
  product: { name: 'demo', buffcore: '0.6.0', platforms: ['web'], locales: ['en'], features: [] },
  modules: [
    {
      key: 'things',
      description: 'Things.',
      scope: 'app',
      routes: [
        {
          route: {
            method: 'GET',
            path: '/v1/admin/things',
            roles: ['owner'],
            name: 'list_things',
            mcp: true,
            carries: ['contact'],
            description: 'The things.',
          },
        },
        { route: { method: 'POST', path: '/v1/things', action: { risk: 'low' } } },
        {
          route: { method: 'GET', path: '/v1/admin/things/odd', roles: ['clerk'], name: 'get_odd' },
        },
      ],
      jobs: [{ name: 'things.tidy', every: '0 3 * * *' }, { name: 'things.sent' }],
      hooks: { 'server.audit': () => undefined },
      contributes: [
        { to: 'notifications.kinds', entries: { 'things.ready': {} } },
        { to: 'content.kinds', entries: { thing: {} } },
      ],
      switches: { tidying: { description: 'Tidying' } },
      settings: z.object({ limit: z.number() }),
      seeds: { minimal: () => undefined },
    },
  ],
} as unknown as Composition;

describe('the app inventory', () => {
  it('shows a flow offer in JSON and text and flags the mark without an offer', async () => {
    const marked = handle(
      route({
        name: 'read_status',
        method: 'GET',
        path: '/v1/ext/example/status',
        description: 'Read the account status and return whether it is available.',
        response: ok,
        flow: true,
      }),
      async () => ({ ok: true }),
    );
    const extension = (offers: string[]) =>
      defineExtension({
        key: 'example',
        description: 'An example of a reviewed offer.',
        routes: [marked],
        offers,
      });
    const product = {
      ...composition.product,
      extensions: { example: { package: '@test/example', reads: [], hosts: [] } },
    };
    const enabled = { product, modules: [extension(['example.read_status'])] };
    expect(inventory(enabled).problem).toBeNull();
    expect(inventory({ product, modules: [extension([])] }).problem).toContain(
      'flow: true requires an extension offer',
    );
    const load = vi.spyOn(project, 'loadComposition').mockResolvedValue(enabled);
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      await printManifest({ json: true });
      expect(JSON.parse(String(log.mock.calls[0]?.[0])).modules[0].routes[0].flow).toBe(true);
      log.mockClear();
      await printManifest({});
      expect(
        log.mock.calls.some(
          ([line]) =>
            String(line).includes('/v1/ext/example/status') && String(line).includes('flow: true'),
        ),
      ).toBe(true);
    } finally {
      load.mockRestore();
      log.mockRestore();
    }
  });

  it('shows an extension offer in JSON and text independently of machine access', async () => {
    const action = 'sales.start_checkout';
    const sales = defineExtension({
      key: 'sales',
      description: 'Checkout.',
      offers: [action],
      routes: [
        handle(
          route({
            name: 'start_checkout',
            method: 'POST',
            path: '/v1/ext/sales/checkout',
            response: ok,
            action: { risk: 'high', alwaysHuman: true },
            description: 'Start checkout and return the result to the signed-in account member.',
            closedBecause: 'Checkout is for a signed-in member',
          }),
          async () => ({ ok: true }),
        ),
      ],
    });
    const config = {
      product: { ...composition.product, extensions: { sales: { package: '@test/sales' } } },
      modules: [sales],
    };
    const load = vi.spyOn(project, 'loadComposition').mockResolvedValue(config);
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      await printManifest({ json: true });
      const json = JSON.parse(log.mock.calls[0]?.[0] as string);
      expect(json.problem).toBeNull();
      expect(json.modules[0].extension.offers).toEqual([action]);
      expect(json.modules[0].routes[0]).not.toHaveProperty('mcp');
      log.mockClear();
      await printManifest({});
      expect(log).toHaveBeenCalledWith(`    offers to extensions: ${action}`);
    } finally {
      load.mockRestore();
      log.mockRestore();
    }
  });

  it.each(['sensitive-read', 'none-for-machines'] as const)(
    'shows the %s audit mark in JSON and text',
    async (audit) => {
      const marked = {
        ...composition,
        modules: [
          defineModule({
            key: 'reports',
            description: 'Reports.',
            routes: [
              handle(
                route({
                  name: 'read_report',
                  method: 'GET',
                  path: '/v1/reports',
                  response: ok,
                  audit,
                }),
                async () => ({ ok: true }),
              ),
            ],
          }),
        ],
      };
      const inv = inventory(marked);
      expect(inv.problem).toBeNull();
      expect(inv.modules[0]?.routes[0]?.audit).toBe(audit);
      const load = vi.spyOn(project, 'loadComposition').mockResolvedValue(marked);
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      try {
        await printManifest({ json: true });
        const json = JSON.parse(log.mock.calls[0]?.[0] as string);
        expect(json.modules[0].routes[0].audit).toBe(audit);
        log.mockClear();
        await printManifest({});
        expect(
          log.mock.calls.some(
            ([line]) => String(line).includes('/v1/reports') && String(line).includes(audit),
          ),
        ).toBe(true);
      } finally {
        load.mockRestore();
        log.mockRestore();
      }
    },
  );

  it('names each route by its key and marks what it offers machines and the kinds it carries', () => {
    const [things] = inventory(composition).modules;
    expect(things?.owner).toBe('product');
    expect(things?.routes.slice(0, 2)).toEqual([
      {
        method: 'GET',
        path: '/v1/admin/things',
        access: 'roles: owner',
        key: 'things.list_things',
        name: 'list_things',
        mcp: true,
        carries: ['contact'],
        description: 'The things.',
      },
      // Unnamed, not offered, carrying nothing: none of those keys.
      { method: 'POST', path: '/v1/things', access: 'signed-in', action: { risk: 'low' } },
    ]);
  });

  it("lists each module's jobs, hooks, contributions, switches, settings, roles and seeds", () => {
    const [things] = inventory(composition).modules;
    expect(things).toMatchObject({
      file: null,
      jobs: [{ name: 'things.tidy', every: '0 3 * * *' }, { name: 'things.sent' }],
      hooks: ['server.audit'],
      contributes: [
        { to: 'notifications.kinds', keys: ['things.ready'] },
        { to: 'content.kinds', keys: ['thing'] },
      ],
      switches: ['tidying'],
      settings: ['limit'],
      roles: ['owner', 'clerk'],
      seeds: ['minimal'],
    });
  });

  it("says why the app wouldn't start, and still lists what it can", () => {
    const inv = inventory(composition);
    expect(inv.problem).toBe('Module "things": POST /v1/things needs a name, e.g. "publish_set"');
    expect(inv.modules.map((m) => m.key)).toEqual(['things']);
  });

  it('lists the events a module derives from its settings once the app starts', () => {
    const paid = defineModule({
      key: 'paid',
      description: 'Paid.',
      settings: z.object({ kinds: z.array(z.string()).default(['plan']) }),
      eventsFromSettings: () => ({ 'paid.item_paid': {} }),
    });
    const inv = inventory({ ...composition, modules: [paid] } as Composition);
    expect(inv.problem).toBeNull();
    expect(inv.modules[0]?.events).toEqual(['paid.item_paid']);
  });

  it('lists what each module contributes, and what was skipped because its owner is off', () => {
    const kinds = registry<{ to: string[] }>('alerts.kinds');
    const notes = defineModule({
      key: 'notes',
      description: 'Notes.',
      contributes: [kinds.add({ 'notes.ready': { to: ['member'] } })],
      purposes: [{ key: 'notes.title', class: 'authoring', kind: 'call' }],
    });
    const product = { ...composition.product, features: [] } as Composition['product'];
    const alerts = defineModule({ key: 'alerts', description: 'Alerts.' });
    const on = inventory({ product, modules: [alerts, notes], settings: { gone: {} } });
    expect(on.problem).toBeNull();
    expect(on.modules[1]?.contributes).toEqual([{ to: 'alerts.kinds', keys: ['notes.ready'] }]);
    // `ai` isn't composed: the purpose the old field declares is skipped, and shown.
    expect(on.skipped).toEqual([{ from: 'notes', to: 'ai.purposes', keys: ['notes.title'] }]);
    expect(on.unusedSettings).toEqual(['gone']);
    const off = inventory({ product, modules: [notes] });
    expect(off.skipped.map((s) => s.to)).toEqual(['ai.purposes', 'alerts.kinds']);
    expect(skippedLines(on)).toEqual([
      "Skipped: notes → ai.purposes (notes.title): its package isn't composed",
      'Unused settings (not composed): gone',
      '',
    ]);
    expect(skippedLines({ skipped: [], unusedSettings: [] })).toEqual([]);
  });

  it('says where each module and role is defined, and lists the screens', () => {
    const inv = inventory(composition, {
      modules: { things: 'src/things/manifest.ts', identity: 'core/identity/manifest.ts' },
      composition: 'src/app.ts',
      roles: ['support'],
      screens: { app: [{ route: '/', file: 'app/index.tsx' }], admin: [] },
    });
    expect(inv.modules[0]?.file).toBe('src/things/manifest.ts');
    expect(inv.roles).toEqual([
      { name: 'owner', file: 'core/identity/manifest.ts', modules: ['things'] },
      { name: 'support', file: 'src/app.ts', modules: [] },
      // Named by a route but declared nowhere the inventory reads.
      { name: 'clerk', file: null, modules: ['things'] },
    ]);
    expect(inv.screens.app).toEqual([{ route: '/', file: 'app/index.tsx' }]);
  });
});

describe('where things are defined', () => {
  let product: string;
  const write = async (path: string, source: string) => {
    await mkdir(dirname(join(product, path)), { recursive: true });
    await writeFile(join(product, path), source);
  };

  beforeAll(async () => {
    product = await mkdtemp(join(tmpdir(), 'ape-inventory-'));
    await write('pnpm-workspace.yaml', 'packages: []\n');
    await write('buffcore.config.ts', 'export default {};\n');
    await write(
      'apps/api/src/app.ts',
      "export default defineApp({ modules: [identity({ roles: ['support', 'analyst'] })] });\n",
    );
    await write(
      'apps/api/src/modules/things/manifest.ts',
      "export default defineModule({\n  key: 'things',\n  purposes: [{ key: 'things.name' }],\n});\n",
    );
    await write('apps/api/src/modules/things/things.test.ts', "defineModule({ key: 'fake' });\n");
    await write('apps/app/src/app/_layout.tsx', '');
    await write('apps/app/src/app/index.tsx', '');
    await write('apps/app/src/app/(tabs)/lesson/[key].tsx', '');
    await write('apps/app/src/app/settings/index.tsx', '');
    await write(
      'apps/admin/src/main.tsx',
      [
        "import { ThingsScreen } from './things/ThingsScreen.tsx';",
        "import { labSections } from './lab/section';",
        'const options = {',
        "  people: { accountTabs: [{ key: 'x', screen: Tab }] },",
        '  sections: [',
        "    { key: 'things', items: [{ key: 'list', path: '/things', roles: r.roles, screen: ThingsScreen }] },",
        '    ...labSections(true),',
        '  ],',
        '};',
      ].join('\n'),
    );
    await write('apps/admin/src/things/ThingsScreen.tsx', '');
    await write(
      'apps/admin/src/lab/section.ts',
      "import { LabScreen } from './LabScreen.tsx';\nexport const labSections = () => [{ items: [{ path: '/lab', screen: LabScreen }] }];\n",
    );
    await write('apps/admin/src/lab/LabScreen.tsx', '');
  });
  afterAll(async () => rm(product, { recursive: true, force: true }));

  it("finds a product's modules, roles, app routes and admin sections", async () => {
    const sources = await locate(product);
    expect(sources.modules.things).toBe('apps/api/src/modules/things/manifest.ts');
    expect(sources.modules.fake).toBeUndefined();
    // BuffCore's own modules, from wherever `@buffcore/modules` resolves.
    expect(sources.modules.identity).toMatch(/identity\/manifest\.(ts|js)$/);
    expect(sources.composition).toBe('apps/api/src/app.ts');
    expect(sources.roles).toEqual(['support', 'analyst']);
    expect(sources.screens.app).toEqual([
      { route: '/', file: 'apps/app/src/app/index.tsx' },
      { route: '/lesson/[key]', file: 'apps/app/src/app/(tabs)/lesson/[key].tsx' },
      { route: '/settings', file: 'apps/app/src/app/settings/index.tsx' },
    ]);
    expect(sources.screens.admin).toEqual([
      { path: '/things', screen: 'ThingsScreen', file: 'apps/admin/src/things/ThingsScreen.tsx' },
      { path: '/lab', screen: 'LabScreen', file: 'apps/admin/src/lab/LabScreen.tsx' },
    ]);
  });

  it("finds the playground's, and every path it names exists", async () => {
    const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
    const sources = await locate(join(repo, 'apps', 'playground'));
    expect(sources.modules.notes).toBe('apps/playground/src/modules/notes/manifest.ts');
    expect(sources.roles).toEqual(['support', 'content']);
    expect(sources.screens.admin).toContainEqual(
      expect.objectContaining({ path: '/playground/notes', screen: 'NotesScreen' }),
    );
    const paths = [
      ...Object.values(sources.modules),
      ...sources.screens.app.map((s) => s.file),
      ...sources.screens.admin.map((s) => s.file),
    ];
    for (const path of paths) expect(existsSync(join(repo, path)), path).toBe(true);
  });

  it("prints the playground's, with what notes contributes", async () => {
    const lines: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((line) => void lines.push(line));
    try {
      await printManifest({});
    } finally {
      log.mockRestore();
    }
    expect(lines).toContain(
      '    contributes: identity.parts (note), ops.checks (notes.purposes), content.kinds (tip), notifications.kinds (notes.ready), privacy.onExportAccount (notes), profiles.onDeleteProfile (notes), privacy.onDeleteAccount (notes)',
    );
    expect(lines.some((line) => line.startsWith("The app won't start"))).toBe(false);
  }, 30_000);
});
