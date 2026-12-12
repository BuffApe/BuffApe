import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { devProcesses } from './commands/dev.ts';
import { apiPaths, caddyfile } from './commands/server/caddyfile.ts';
import { checkDeploy } from './commands/server/deploy-chain.ts';
import type { ServerPlan } from './commands/server/files.ts';
import { declaredPages } from './commands/server/pages.ts';
import { planFor, siteOf } from './commands/server/setup.ts';

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
/** A product folder with the given files, each `[path, contents]`. */
function folder(...files: [string, string][]) {
  const root = mkdtempSync(join(tmpdir(), 'ape-pages-'));
  dirs.push(root);
  for (const [path, text] of files) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}
/** A composition with one package declaring these pages; no imports, so it loads from a temp folder. */
const composition = (...paths: string[]) =>
  `export default { product: {}, modules: [{ key: 'docs', description: 'Docs.', pages: ${JSON.stringify(
    paths.map((path) => ({ path })),
  )} }] };\n`;

const plan: ServerPlan = {
  name: 'shop',
  address: 'shop.example.test',
  tls: 'letsencrypt',
  images: { postgres: 'postgres@sha256:1', redis: 'redis@sha256:2' },
  services: [{ name: 'api', entry: 'src/server.ts' }],
};

/** The written Caddyfile's API matcher, read back as Caddy's `path` matcher reads it. */
function toApi(file: string, url: string): boolean {
  const line = file.split('\n').find((l) => l.startsWith('\t@api path '));
  const paths = (line ?? '').slice('\t@api path '.length).split(' ');
  const path = url.toLowerCase();
  return paths.some((p) => (p.endsWith('*') ? path.startsWith(p.slice(0, -1)) : path === p));
}

describe('the page door in the Caddyfile', () => {
  it('sends exactly the declared pages to the API, and the rest as before', () => {
    const before = caddyfile(plan);
    const file = caddyfile({ ...plan, pages: ['/docs/*', '/pricing'] });
    expect(file).toContain(
      '\t@api path /v1/* /health /mcp /mcp/* /.well-known/* /docs/* /pricing\n',
    );
    // Only the matcher line differs.
    const changed = file.split('\n').filter((line, i) => line !== before.split('\n')[i]);
    expect(changed).toEqual([
      '\t@api path /v1/* /health /mcp /mcp/* /.well-known/* /docs/* /pricing',
    ]);
    for (const url of ['/docs/x', '/docs/', '/pricing', '/v1/notes', '/health']) {
      expect(toApi(file, url)).toBe(true);
    }
    for (const url of ['/blog/x', '/docs', '/pricing/x', '/', '/admin/audit']) {
      expect(toApi(file, url)).toBe(false);
    }
    expect(toApi(before, '/docs/x')).toBe(false);
  });

  it('refuses a path that could change the Caddyfile', () => {
    expect(apiPaths({})).toBe('/v1/* /health /mcp /mcp/* /.well-known/*');
    for (const bad of ['/docs/* {', '/x\n\trespond 200', '/*', 'docs', '/a b']) {
      expect(() => caddyfile({ ...plan, pages: [bad] })).toThrow(/can't go in the Caddyfile/);
    }
  });
});

describe('the declared pages', () => {
  it("are read from the product's composition, checked as the API checks them", async () => {
    expect(await declaredPages(folder(['src/app.ts', composition('/docs/*', '/pricing')]))).toEqual(
      ['/docs/*', '/pricing'],
    );
    expect(await declaredPages(folder(['apps/api/src/app.ts', composition()]))).toEqual([]);
    expect(await declaredPages(folder(['buffcore.config.ts', '']))).toEqual([]);
    await expect(declaredPages(folder(['src/app.ts', composition('/v1/*')]))).rejects.toThrow(
      'docs: the page path "/v1/*" is under /v1, which the product uses.',
    );
  });

  it("resolve pages declared as a function with the product's settings", async () => {
    const app = `export default { product: { locales: ['en', 'es'] }, modules: [{ key: 'docs', description: 'Docs.', pages: (app) => app.product.locales.flatMap((l, i) => [i ? '/' + l + '/docs' : '/docs', (i ? '/' + l : '') + '/docs/*'].map((path) => ({ path }))) }] };
`;
    expect(await declaredPages(folder(['src/app.ts', app]))).toEqual([
      '/docs',
      '/docs/*',
      '/es/docs',
      '/es/docs/*',
    ]);
  });

  it("refuse a page over one of the product's own admin screens", async () => {
    const main =
      "createAdmin({ sections: [{ key: 'r', items: [{ key: 'r', path: '/reports', label: 'r', screen: Reports }] }] });";
    const root = folder(['src/app.ts', composition('/reports/*')], ['admin/src/main.tsx', main]);
    await expect(declaredPages(root)).rejects.toThrow(
      'docs: the page path "/reports/*" overlaps /reports, an admin screen in',
    );
    const other = folder(['src/app.ts', composition('/docs/*')], ['admin/src/main.tsx', main]);
    expect(await declaredPages(other)).toEqual(['/docs/*']);
  });

  it('are checked against the admin screens by a deploy too, before anything is built', async () => {
    const clash = async () => {
      throw new Error('docs: the page path "/reports/*" overlaps /reports, an admin screen in x.');
    };
    let verified = false;
    const run = checkDeploy(
      'product',
      'workspace',
      'sha',
      { running: '' },
      true,
      () => 0,
      () => {},
      async () => {
        verified = true;
        return { code: 0, output: '' };
      },
      clash,
    );
    await expect(run).rejects.toThrow(
      'Deploy refused: docs: the page path "/reports/*" overlaps /reports, an admin screen in x. Nothing was built or sent.',
    );
    expect(verified).toBe(false);
    const thrown = async () => {
      throw 'the composition did not load.';
    };
    const lint = () => 0;
    await expect(
      checkDeploy(
        'product',
        'workspace',
        'sha',
        { running: '' },
        true,
        lint,
        () => {},
        undefined,
        thrown,
      ),
    ).rejects.toThrow('Deploy refused: the composition did not load. Nothing was built or sent.');
  });

  it('go into the plan setup writes the Caddyfile from', async () => {
    const root = folder(
      ['buffcore.config.ts', "export default { name: 'shop', features: [], processes: [] };"],
      ['src/app.ts', composition('/docs/*')],
    );
    const images = () => plan.images;
    const got = await planFor(root, siteOf({ domain: 'shop.example.test' }), images);
    expect(got.pages).toEqual(['/docs/*']);
    expect(toApi(caddyfile(got), '/docs/x')).toBe(true);
  });

  it("are told to the admin's development server, which sends them to the API", () => {
    const root = folder(['apps/api/src/server.ts', ''], ['apps/admin/package.json', '{}']);
    const env = {
      APE_ENV: 'development' as const,
      APE_API_PORT: 4394,
      APE_API_URL: 'http://localhost:4394',
      APE_ADMIN_URL: 'http://localhost:4395',
      APE_APP_URL: 'http://localhost:4396',
    };
    const admin = (pages?: string[]) =>
      devProcesses(root, [], env, false, undefined, pages).find((p) => p.name === 'admin')?.env;
    expect(admin(['/docs/*', '/pricing'])).toMatchObject({ APE_PAGE_PATHS: '/docs/*,/pricing' });
    expect(admin()).not.toHaveProperty('APE_PAGE_PATHS');
  });
});
