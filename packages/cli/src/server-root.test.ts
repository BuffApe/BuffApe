// A package at the product's root (`site`): the written Caddyfile and `ape dev` send `/` and every
// path the admin console doesn't use to the API, and the console's paths to its files. Without
// one, the Caddyfile is byte for byte what it was.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { devProcesses } from './commands/dev.ts';
import { caddyfile, consolePaths } from './commands/server/caddyfile.ts';
import { checkConsole } from './commands/server/deploy.ts';
import { parseState, stateScript } from './commands/server/deploy-script.ts';
import type { ServerPlan } from './commands/server/files.ts';
import { consoleParts, declaredPages, publicClashes } from './commands/server/pages.ts';
import { planFor, siteOf } from './commands/server/setup.ts';

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
function folder(...files: [string, string][]) {
  const root = mkdtempSync(join(tmpdir(), 'ape-root-'));
  dirs.push(root);
  for (const [path, text] of files) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}
/** A composition: docs under /docs, and the site at the root when `root` is set. */
const composition = (root: boolean) =>
  `export default { product: ${root ? "{ root: 'site' }" : '{}'}, modules: [{ key: 'docs', description: 'Docs.', pages: [{ path: '/docs/*' }] }${
    root ? ", { key: 'site', description: 'Site.', pages: [{ path: '/' }, { path: '/*' }] }" : ''
  }] };\n`;
const reports =
  "createAdmin({ sections: [{ key: 'r', items: [{ key: 'r', path: '/reports', label: 'r', screen: Reports }] }] });";

const base: ServerPlan = {
  name: 'shop',
  address: '192.0.2.5',
  tls: 'internal',
  images: { postgres: 'p', redis: 'r' },
  services: [],
  push: true,
  web: true,
  appOrigin: 'https://192.0.2.5:8443',
  pages: ['/docs/*', '/pricing'],
  console: {
    apiUrl: 'https://192.0.2.5',
    appUrl: 'https://192.0.2.5:8443',
    environment: 'staging',
  },
};

const POLICY =
  "default-src 'self'; script-src 'self' https://www.gstatic.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://firebaseinstallations.googleapis.com https://fcmregistrations.googleapis.com; frame-src 'self' https://192.0.2.5:8443; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

/** The Caddyfile `ape server setup` wrote for `base` before a package could take the root. */
const BEFORE = [
  "# shop's web server, from ape server setup. HTTPS for 192.0.2.5:",
  "# Caddy's own certificate authority, for an address only the server's network reaches.",
  "# The API's paths go to the API; the rest is the admin console's files. The web app, if any,",
  '# is its own site below.',
  '{',
  '\tskip_install_trust',
  '}',
  '',
  '192.0.2.5 {',
  '\ttls internal',
  '\tencode zstd gzip',
  '\t@api path /v1/* /health /mcp /mcp/* /.well-known/* /docs/* /pricing',
  '\thandle @api {',
  '\t\treverse_proxy 127.0.0.1:4300',
  '\t}',
  '\thandle /console.json {',
  '\t\theader Content-Type application/json',
  '\t\theader Cache-Control no-store',
  '\t\trespond `{"apiUrl":"https://192.0.2.5","appUrl":"https://192.0.2.5:8443","environment":"staging"}` 200',
  '\t}',
  '\thandle {',
  '\t\theader {',
  '\t\t\tStrict-Transport-Security "max-age=31536000"',
  '\t\t\tX-Content-Type-Options "nosniff"',
  '\t\t\tX-Frame-Options "DENY"',
  '\t\t\tReferrer-Policy "same-origin"',
  `\t\t\tContent-Security-Policy "${POLICY}"`,
  '\t\t}',
  '\t\troot * /srv/admin',
  '\t\ttry_files {path} /index.html',
  '\t\tfile_server',
  '\t}',
  '}',
  '',
  'https://192.0.2.5:8443 {',
  '\ttls internal',
  '\tencode zstd gzip',
  '\theader {',
  '\t\tStrict-Transport-Security "max-age=31536000"',
  '\t\tX-Content-Type-Options "nosniff"',
  '\t\tReferrer-Policy "strict-origin-when-cross-origin"',
  `\t\tContent-Security-Policy "frame-ancestors 'self' https://192.0.2.5"`,
  '\t}',
  '\troot * /srv/app',
  '\ttry_files {path} {path}.html /index.html',
  '\tfile_server',
  '}',
  '',
].join('\n');

/** Where Caddy sends a path, read back from the written file as its `path` matchers read it. */
function routeOf(file: string, url: string): 'api' | 'console' {
  const matcher = (name: string) =>
    (file.split('\n').find((l) => l.startsWith(`\t@${name} path `)) ?? '')
      .slice(`\t@${name} path `.length)
      .split(' ')
      .filter(Boolean);
  const path = url.toLowerCase();
  const hit = (paths: string[]) =>
    paths.some((p) => (p.endsWith('*') ? path.startsWith(p.slice(0, -1)) : path === p));
  if (hit(matcher('api'))) return 'api';
  if (file.includes('\thandle @console {')) return hit(matcher('console')) ? 'console' : 'api';
  return 'console';
}

describe('the Caddyfile with a package at the root', () => {
  it('is byte for byte the same without one', () => {
    expect(caddyfile(base)).toBe(BEFORE);
  });

  it('sends /, the site and unclaimed paths to the API, and the console its own paths', () => {
    const file = caddyfile({ ...base, root: { console: ['app', 'people', 'reports'] } });
    expect(file).toContain(
      '\t@api path /v1/* /health /mcp /mcp/* /.well-known/* /docs/* /pricing\n',
    );
    expect(file).toContain('\t@console path /app /app/* /people /people/* /reports /reports/*\n');
    expect(file).toContain('\thandle @console {\n\t\theader {\n');
    expect(file).toContain('\thandle {\n\t\treverse_proxy 127.0.0.1:4300\n\t}\n}\n');
    for (const url of ['/', '/about', '/es/about', '/docs/x', '/v1/x', '/Pricing', '/apps']) {
      expect(routeOf(file, url)).toBe('api');
    }
    for (const url of ['/app', '/app/x', '/people/a', '/reports', '/APP']) {
      expect(routeOf(file, url)).toBe('console');
    }
    // Without a package at the root, everything else is the console's, as before.
    for (const url of ['/', '/about']) expect(routeOf(BEFORE, url)).toBe('console');
    // Only the comment, the console's matcher and the last handle differ.
    const added = file.split('\n').filter((line) => !BEFORE.split('\n').includes(line));
    expect(added).toEqual([
      "# The API's paths, / and every path the admin console doesn't use go to the API (a package",
      "# answers the root); the console's paths are its files. The web app, if any, is its own site.",
      '\t@console path /app /app/* /people /people/* /reports /reports/*',
      '\thandle @console {',
    ]);
  });

  it('refuses a console path that could change the Caddyfile', () => {
    expect(consolePaths(['app', 'console.json'])).toBe('/app /app/* /console.json /console.json/*');
    for (const bad of ['a b', 'x}', 'Reports', '', 'a/b']) {
      expect(() => caddyfile({ ...base, root: { console: [bad] } })).toThrow(
        /can't go in the Caddyfile/,
      );
    }
  });
});

describe("the root's paths from the product", () => {
  it("lists the console's parts with the product's own admin screens", async () => {
    const parts = await consoleParts(folder(['admin/src/main.tsx', reports]));
    expect(parts).toContain('app');
    expect(parts).toContain('people');
    expect(parts).toContain('oauth');
    expect(parts.at(-1)).toBe('reports');
    expect(parts).not.toContain('v1');
  });

  it("lists the console's public files too, as dev and Caddy both keep them", async () => {
    const parts = await consoleParts(
      folder(
        ['admin/package.json', '{}'],
        ['admin/public/Logo.SVG', 'made-up'],
        ['admin/src/main.tsx', reports],
      ),
    );
    expect(parts.slice(-2)).toEqual(['reports', 'logo.svg']);
  });

  it('leaves out a public file a Caddy path cannot hold, with a warning, never an error', async () => {
    const warned: string[] = [];
    const parts = await consoleParts(
      folder(
        ['admin/package.json', '{}'],
        ['admin/public/My Logo.png', 'made-up'],
        ['admin/public/robots.txt', 'made-up'],
      ),
      (line) => warned.push(line),
    );
    expect(parts.at(-1)).toBe('robots.txt');
    expect(parts).not.toContain('my logo.png');
    expect(warned).toEqual([
      'The admin console\'s public file "my logo.png" is left out of the console\'s paths (only a-z, 0-9 and . _ ~ - go in one): the site answers it. Rename it to serve it from the console.',
    ]);
  });

  it("warns at setup when a public file takes a language's or a page's first part", async () => {
    const root = folder(
      ['admin/package.json', '{}'],
      ['admin/public/es', 'made-up'],
      ['admin/public/docs', 'made-up'],
      ['admin/public/favicon.svg', 'made-up'],
    );
    expect(publicClashes(root, ['/docs/*'], ['en', 'es'])).toEqual([
      'The admin console\'s public file "docs" takes /docs from the site: the console answers it. Rename the file to give the path back.',
      'The admin console\'s public file "es" takes /es from the site: the console answers it. Rename the file to give the path back.',
    ]);
    expect(publicClashes(root, [], ['en'])).toEqual([]);
  });

  it('go into the plan: the root out of the API paths, the console listed', async () => {
    const config = [
      'buffcore.config.ts',
      "export default { name: 'shop', features: [] };",
    ] as const;
    const images = () => base.images;
    const site = siteOf({ domain: 'shop.example.test' });
    const root = folder(
      [...config],
      ['src/app.ts', composition(true)],
      ['admin/src/main.tsx', reports],
    );
    expect(await declaredPages(root)).toEqual(['/docs/*', '/', '/*']);
    const got = await planFor(root, site, images);
    expect(got.pages).toEqual(['/docs/*']);
    expect(got.root?.console).toContain('reports');
    expect(routeOf(caddyfile(got), '/')).toBe('api');
    expect(routeOf(caddyfile(got), '/reports/x')).toBe('console');
    const plain = await planFor(
      folder([...config], ['src/app.ts', composition(false)]),
      site,
      images,
    );
    expect(plain.root).toBeUndefined();
    expect(routeOf(caddyfile(plain), '/')).toBe('console');
  });
});

describe('ape dev with a package at the root', () => {
  const root = folder(['apps/api/src/server.ts', ''], ['apps/admin/package.json', '{}']);
  const env = {
    APE_ENV: 'development' as const,
    APE_API_PORT: 4394,
    APE_API_URL: 'http://localhost:4394',
    APE_ADMIN_URL: 'http://localhost:4395',
    APE_APP_URL: 'http://localhost:4396',
  };
  const admin = (pages?: string[], console?: string[]) =>
    devProcesses(root, [], env, false, undefined, pages, console).find((p) => p.name === 'admin')
      ?.env;

  it("tells the console's server its paths, and the pages without the root", () => {
    expect(admin(['/docs/*', '/', '/*'], ['app', 'people'])).toEqual({
      VITE_API_URL: 'http://localhost:4394',
      VITE_APP_URL: 'http://localhost:4396',
      APE_PAGE_PATHS: '/docs/*',
      APE_CONSOLE_PATHS: 'app,people',
    });
  });

  it('tells it what it did before without one', () => {
    expect(admin(['/docs/*'])).toEqual({
      VITE_API_URL: 'http://localhost:4394',
      VITE_APP_URL: 'http://localhost:4396',
      APE_PAGE_PATHS: '/docs/*',
    });
    expect(admin()).toEqual({
      VITE_API_URL: 'http://localhost:4394',
      VITE_APP_URL: 'http://localhost:4396',
    });
  });
});

describe('ape deploy with a package at the root', () => {
  const root = folder(['admin/src/main.tsx', reports]);
  const state = (line: string) =>
    parseState(`api=https://shop.example.test\narch=amd64\n${line}`, 'deploy@192.0.2.5', 'shop');

  it("reads the console's paths from the server's Caddyfile", () => {
    expect(stateScript('shop')).toContain(
      `sed -n 's/^[[:space:]]*@console path /console=/p' "$dir/Caddyfile"`,
    );
    expect(state('console=/app /app/*').console).toBe('/app /app/*');
    expect(state('').console).toBeUndefined();
  });

  it('goes on when the Caddyfile names the console paths the admin has now', async () => {
    const written = consolePaths(await consoleParts(root));
    await checkConsole(root, { root: 'site' }, state(`console=${written}`), 'deploy@192.0.2.5');
    await checkConsole(root, {}, state(''), 'deploy@192.0.2.5');
  });

  it('refuses before any change when they differ: setup again', async () => {
    const before = consolePaths((await consoleParts(root)).filter((p) => p !== 'reports'));
    const again =
      "deploy@192.0.2.5's Caddyfile names other console paths than the admin console has now: run ape server setup there again, then deploy. Nothing was changed.";
    await expect(
      checkConsole(root, { root: 'site' }, state(`console=${before}`), 'deploy@192.0.2.5'),
    ).rejects.toThrow(again);
    // A site added since setup, or removed since.
    await expect(
      checkConsole(root, { root: 'site' }, state(''), 'deploy@192.0.2.5'),
    ).rejects.toThrow(again);
    await expect(
      checkConsole(root, {}, state('console=/app /app/*'), 'deploy@192.0.2.5'),
    ).rejects.toThrow(again);
  });
});
