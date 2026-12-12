import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  exportNames,
  importsOf,
  isTestFile,
  type Owned,
  type Resolve,
  reachesIn,
  tablesIn,
} from './commands/boundaries.ts';
import { addedReaches, findReaches, ownerMap, report } from './commands/check-boundaries.ts';
import { checkCompatible } from './commands/compatible.ts';

/** Two packages of a made-up product: `a` reaches into `b` (`/repo/api/modules/…`). */
const b: Owned = {
  key: 'b',
  dir: '/repo/api/modules/b',
  entry: 'api/modules/b/index.ts',
  tables: ['b_things', 'b_parts'],
  entities: ['Thing'],
  exports: ['thingsOf', 'Thing', 'B_SQL'],
};
const a: Owned = { ...b, key: 'a', dir: '/repo/api/modules/a', tables: ['a_rows'], entities: [] };
const packages = [a, b];
/** Relative paths by path; `@acme/b` is b's package export. */
const resolve: Resolve = (spec, from) =>
  spec === '@acme/b'
    ? '/repo/api/modules/b/index.ts'
    : spec.startsWith('.')
      ? new URL(spec, `file://${from}`).pathname
      : undefined;
const reaches = (text: string, file = '/repo/api/modules/a/routes.ts') =>
  reachesIn(file, text, packages, resolve).map((r) => `${r.line} ${r.kind} ${r.to}: ${r.message}`);
/** An extension's package (made with `defineExtension`): it reaches outside only through outbound(ctx). */
const ext: Owned = {
  ...{ key: 'ext', dir: '/repo/packages/ext/src', entry: '@acme/ext', tables: [] },
  ...{ entities: [], exports: [], extension: true },
};
const raw = (text: string, file = '/repo/packages/ext/src/server.ts') =>
  reachesIn(file, text, [...packages, ext], resolve).map((r) => `${r.line} ${r.kind} ${r.to}`);

describe("profiles' reads in extensions", () => {
  const names = ['listProfiles', 'findProfiles', 'seedProfile', 'PROFILES_SQL'];
  const source = (name: string) => `\nimport { ${name} } from '@buffcore/modules/profiles';`;
  const inspect = (text: string, file = `${ext.dir}/server.ts`) =>
    reachesIn(file, text, [...packages, ext], resolve);

  it.each(names)('refuses %s even without profiles in the composition', (name) => {
    expect(inspect(source(name))).toEqual([
      {
        file: `${ext.dir}/server.ts`,
        line: 2,
        from: 'ext',
        to: 'profiles',
        kind: 'file',
        message: `imports profiles' ${name}: direct profile reads and seeds bypass an extension's reads grant; use reads covered by its grant through runAction instead`,
      },
    ]);
  });

  it.each(names)('keeps %s open to products, tests and test helpers', (name) => {
    for (const file of [
      `${a.dir}/routes.ts`,
      `${ext.dir}/server.test.ts`,
      `${ext.dir}/test/setup.ts`,
      `${ext.dir}/tests/setup.ts`,
      `${ext.dir}/e2e/setup.ts`,
      `${ext.dir}/testing.ts`,
    ])
      expect(inspect(source(name), file)).toEqual([]);
  });

  it('catches aliases and re-exports while leaving other profile services open', () => {
    expect(inspect(source('listProfiles as list'))).toHaveLength(1);
    expect(
      inspect("export { findProfiles as find } from '@buffcore/modules/profiles';"),
    ).toHaveLength(1);
    expect(inspect(source('onProfileCreated, type FoundProfile'))).toEqual([]);
  });

  it('catches a namespace import, a star re-export and a dynamic import of profiles', () => {
    for (const text of [
      "import * as p from '@buffcore/modules/profiles';\nexport const n = p.listProfiles;",
      "export * from '@buffcore/modules/profiles';",
      "export const load = () => import('@buffcore/modules/profiles');",
    ]) {
      expect(inspect(text)).toHaveLength(1);
    }
  });

  it('reports the restriction and exit 1 through ape check compatible', async () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const dir = mkdtempSync(join(here, '../.fu4-'));
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const exitCode = process.exitCode;
    try {
      const file = join(dir, 'reads.ts');
      writeFileSync(file, names.map(source).join('\n'));
      writeFileSync(
        join(dir, 'package.json'),
        JSON.stringify({
          name: '@acme/ext',
          type: 'module',
          exports: { '.': './server.ts' },
          scripts: { test: 'vitest run' },
        }),
      );
      writeFileSync(
        join(dir, 'server.ts'),
        `export default ${JSON.stringify({
          key: 'ext',
          description: 'An extension.',
          extension: { reads: [], hosts: [] },
        })};`,
      );
      writeFileSync(join(dir, 'reads.test.ts'), '');
      await checkCompatible(dir, { json: true }, join(here, '../../../apps/playground'));
      expect(process.exitCode).toBe(1);
      const result = JSON.parse(String(output.mock.calls.at(-1)?.[0]));
      expect(result.ok).toBe(false);
      expect(result.checks.find((c: { id: string }) => c.id === 'boundaries')).toMatchObject({
        ok: false,
        problems: names.map(
          (name, i) =>
            `${file.replaceAll('\\', '/')}:${i * 2 + 2}: imports profiles' ${name}: direct profile reads and seeds bypass an extension's reads grant; use reads covered by its grant through runAction instead`,
        ),
      });
    } finally {
      output.mockRestore();
      process.exitCode = exitCode;
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe('ape check boundaries: the rules', () => {
  it("fails an import of another package's file, naming its public entry", () => {
    expect(reaches("import { thingsOf } from '../b/service.ts';")).toEqual([
      "1 file b: imports b's file service.ts: import thingsOf from b's public entry (api/modules/b/index.ts)",
    ]);
  });

  it('says to ask the package for a service when its entry offers none', () => {
    expect(reaches("\nimport { secret } from '../b/internals.ts';")).toEqual([
      "2 file b: imports b's file internals.ts: its public entry (api/modules/b/index.ts) doesn't offer secret yet; ask b for a service",
    ]);
  });

  it("fails an import of another package's entity, through its entry or its file", () => {
    const viaEntry = reaches("import { Thing, thingsOf } from '../b/index.ts';");
    const viaFile = reaches("import { Thing } from '../b/entities.ts';");
    const viaExport = reaches("import type { Thing as T } from '@acme/b';");
    const message =
      "1 entity b: imports b's entity Thing: call b's public services (api/modules/b/index.ts) instead, or ask b for one";
    expect(viaEntry).toEqual([message]);
    expect(viaFile).toEqual([message]);
    expect(viaExport).toEqual([message]);
  });

  it("fails SQL that names another package's table, in a string, a template or a builder", () => {
    const source = [
      "await em.execute('select id from b_things where id = ?', [id]);",
      'await em.execute(`update a_rows set n = 1',
      '  where id in (select id from b_parts)`);',
      "db.selectFrom('b_things').selectAll();",
    ].join('\n');
    expect(reaches(source)).toEqual([
      "1 sql b: SQL names b's table b_things: call b's public services (api/modules/b/index.ts) instead, or ask b for one",
      "3 sql b: SQL names b's table b_parts: call b's public services (api/modules/b/index.ts) instead, or ask b for one",
      "4 sql b: SQL names b's table b_things: call b's public services (api/modules/b/index.ts) instead, or ask b for one",
    ]);
  });

  it("passes the public entry, a package's own files and tables, a relation, prose and comments", () => {
    const source = [
      "import { thingsOf, B_SQL } from '../b/index.ts';",
      "import { thingsOf as of } from '@acme/b';",
      "import { local } from './service.ts';",
      "import { sum } from '../../shared/sum.ts';",
      "await em.execute('select * from a_rows');",
      `await em.execute(\`select n from a_rows r join \${B_SQL.things} t on t.id = r.thing_id\`);`,
      "t('Pick one from b_things'); // select * from b_things",
      '/* delete from b_parts */',
    ].join('\n');
    expect(reaches(source)).toEqual([]);
  });

  it('lets tests and test helpers reach in, and holds no file outside every package', () => {
    const reachIn = "import { Thing } from '../b/entities.ts';";
    for (const file of ['routes.test.ts', 'test/setup.ts', 'testing.ts']) {
      expect(reaches(reachIn, `/repo/api/modules/a/${file}`)).toEqual([]);
    }
    expect(reaches("import { Thing } from './modules/b/entities.ts';", '/repo/api/app.ts')).toEqual(
      [],
    );
    expect(isTestFile('src/x.test.tsx')).toBe(true);
    expect(isTestFile('src/contest.ts')).toBe(false);
  });

  it('fails raw network, file and process access in an extension, naming outbound(ctx)', () => {
    const source = [
      "import { readFile } from 'node:fs/promises';",
      "import http from 'http';",
      "export { connect } from 'node:net';",
      "const run = await import('node:child_process');",
      "import { Worker } from 'worker_threads';",
      "import dgram from 'node:dgram';",
      "import * as fs from 'fs';",
      "import https from 'node:https';",
      'const res = await fetch(url);',
      "await globalThis.fetch (url, { method: 'POST' });",
      "import tls from 'node:tls';",
      "import { connect } from 'http2';",
      "import { lookup } from 'node:dns';",
    ].join('\n');
    expect(raw(source)).toEqual([
      '1 raw node:fs/promises',
      '2 raw http',
      '3 raw node:net',
      '5 raw worker_threads',
      '6 raw node:dgram',
      '7 raw fs',
      '8 raw node:https',
      '11 raw node:tls',
      '12 raw http2',
      '13 raw node:dns',
      '4 raw node:child_process',
      '9 raw fetch',
      '10 raw fetch',
    ]);
    const [called] = reachesIn(
      '/repo/packages/ext/src/jobs.ts',
      '\nawait fetch(url);',
      [ext],
      resolve,
    );
    expect(report(called ? [called] : [])[1]).toBe(
      '/repo/packages/ext/src/jobs.ts:2: calls fetch: an extension has no raw network, file or process access: call out through outbound(ctx), to the hosts its grant names',
    );
  });

  it('passes outbound(ctx), other modules, a method named fetch, prose, tests and tools', () => {
    const source = [
      "import { outbound } from '@buffcore/server';",
      "import { createHmac } from 'node:crypto';",
      "import { join } from 'node:path';",
      "import { fsLike } from './fs.ts';",
      'await outbound(ctx).request({ url });',
      'await client.fetch(url); refetch(); prefetch (x);',
      "t('Could not fetch (try again)'); // fetch(url) would be refused",
      '/* import fs from "node:fs"; fetch(url) */',
    ].join('\n');
    expect(raw(source)).toEqual([]);
    const planted = "import fs from 'node:fs';\nawait fetch(url);";
    expect(raw(planted)).toHaveLength(2);
    for (const file of [
      'server.test.ts',
      'testing.ts',
      'test/setup.ts',
      'scripts/seed.ts',
      'tools/icons.ts',
      'vitest.config.ts',
    ]) {
      expect(raw(planted, `/repo/packages/ext/src/${file}`)).toEqual([]);
    }
    // Only an extension is held to it: a module of BuffCore's or the product's isn't.
    expect(reaches(planted)).toEqual([]);
  });

  it("lets a migration move rows from another package's table, once", () => {
    const move = "await em.execute('insert into a_rows select id from b_things');";
    expect(reaches(move, '/repo/api/modules/a/migrations/0003-move.ts')).toEqual([]);
    expect(reaches(move)).toHaveLength(1);
  });

  it('reads imports, re-exports and exported names as written', () => {
    const source = `import def, { type A, b as c } from './x.ts';
export {
  d,
  type E as F,
} from './y.ts';
import './side.ts';
const later = await import('./lazy.ts');`;
    expect(importsOf(source)).toEqual([
      { line: 1, spec: './x.ts', names: ['A', 'b', 'default'] },
      { line: 2, spec: './y.ts', names: ['d', 'E'] },
      { line: 6, spec: './side.ts', names: [] },
      { line: 7, spec: './lazy.ts', names: [] },
    ]);
    const entry =
      "export { d, type E as F } from './y.ts';\nexport const G = 1;\nexport type H = 2;";
    expect(exportNames(entry)).toEqual(['G', 'H', 'd', 'F']);
    expect(tablesIn('const s = "with x as (select 1) select * from y";')).toEqual([
      { line: 1, table: 'y' },
    ]);
    // A table lock, and a subquery another query joins, are SQL too.
    expect(tablesIn("const s = 'lock table b_things in share mode';")).toEqual([
      { line: 1, table: 'b_things' },
    ]);
    expect(tablesIn("const s = '(select id from b_parts)';")).toEqual([
      { line: 1, table: 'b_parts' },
    ]);
  });
});

describe('ape check boundaries: the report', () => {
  const reach = (from: string, to: string, kind: 'file' | 'entity' | 'sql') => ({
    ...{ file: 'x.ts', line: 1, from, to, kind },
    message: `${from} to ${to}`,
  });

  it('fails each reach-in, one line each, and says nothing when there are none', () => {
    const one = reach('automation', 'inbox', 'sql');
    expect(report([one, { ...one, file: 'y.ts', line: 3 }])).toEqual([
      'A package reaches past its boundaries (the ape-add-module and ape-add-extension skills):',
      'x.ts:1: automation to inbox',
      'y.ts:3: automation to inbox',
    ]);
    expect(report([])).toEqual([]);
  });
});

describe('ape check boundaries: in a repository', () => {
  const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const dir = mkdtempSync(join(tmpdir(), 'ape-boundaries-'));
  let playground: Awaited<ReturnType<typeof ownerMap>>;
  // Loading the playground's composition takes seconds, more on a busy machine.
  beforeAll(async () => {
    playground = await ownerMap(join(repo, 'apps', 'playground'));
  }, 60_000);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("reads each package's folder, tables and entities from the playground's composition", () => {
    const { packages, hosts } = playground;
    const identity = packages.find((p) => p.key === 'identity');
    expect(identity?.entry).toBe('packages/modules/src/identity/index.ts');
    expect(identity?.tables).toContain('users');
    expect(identity?.entities).toEqual(expect.arrayContaining(['User', 'Account']));
    expect(identity?.exports).toContain('findPeople');
    expect(packages.find((p) => p.key === 'notes')?.dir).toMatch(
      /apps\/playground\/src\/modules\/notes$/,
    );
    expect(hosts).toEqual(expect.arrayContaining(['@buffcore/modules', 'playground']));
  });

  it('finds planted reach-ins in a git repository (new files too)', () => {
    const file = (path: string, text: string) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    };
    file('api/modules/a/routes.ts', "import { Thing } from '../b/entities.ts';\n");
    file('api/modules/a/routes.test.ts', "import { Thing } from '../b/entities.ts';\n");
    file('api/modules/b/entities.ts', 'export const Thing = defineEntity({});\n');
    file('packages/ext/src/jobs.ts', "import { request } from 'node:https';\nawait fetch(url);\n");
    file('packages/ext/src/jobs.test.ts', 'await fetch(url);\n');
    execFileSync('git', ['init', '-q'], { cwd: dir });
    const root = dir.replaceAll('\\', '/');
    const planted = [...packages, ext].map((p) => ({
      ...p,
      dir: `${root}/${p.dir.slice('/repo/'.length)}`,
    }));
    const found = findReaches(dir, planted, []);
    expect(found.map((r) => `${r.file}:${r.line} ${r.kind} ${r.from} ${r.to}`)).toEqual([
      'api/modules/a/routes.ts:1 entity a b',
      'packages/ext/src/jobs.ts:1 raw ext node:https',
      'packages/ext/src/jobs.ts:2 raw ext fetch',
    ]);
  });

  it('finds none in BuffCore: @buffcore/feedback and @buffcore/waitlist pass', () => {
    expect(findReaches(repo, playground.packages, playground.hosts)).toEqual([]);
  });

  it('finds none in @buffcore/publish: it reaches content, uploads and inbox through their public entries', () => {
    // Publish isn't in the playground's composition here: hold its folder to the same rules.
    const dir = `${repo.replaceAll('\\', '/')}/packages/publish/src`;
    const publish: Owned = {
      ...{ key: 'publish', dir, entry: '@buffcore/publish', tables: [] },
      ...{ entities: [], exports: [], extension: true },
    };
    const keys = playground.packages.map((p) => p.key);
    expect(keys).toEqual(expect.arrayContaining(['content', 'uploads', 'inbox']));
    const found = findReaches(repo, [...playground.packages, publish], playground.hosts);
    expect(found.filter((r) => r.from === 'publish')).toEqual([]);
    // A lock on content's table, or a subquery on uploads', planted in publish, is caught.
    const planted = [
      "await em.execute('lock table content_versions in share mode');",
      "const UPLOADS = '(select id from uploads)';",
    ].join('\n');
    const caught = reachesIn(
      `${dir}/media/planted.ts`,
      planted,
      [...playground.packages, publish],
      () => undefined,
    );
    expect(caught.map((r) => `${r.line} ${r.kind} ${r.to}`)).toEqual([
      '1 sql content',
      '2 sql uploads',
    ]);
  });

  it('finds none in @buffcore/docs: it reaches content through its public SQL and publish', () => {
    // Docs isn't in the playground's composition: hold its folder to the same rules.
    const dir = `${repo.replaceAll('\\', '/')}/packages/docs/src`;
    const docs: Owned = {
      ...{ key: 'docs', dir, entry: '@buffcore/docs', tables: [] },
      ...{ entities: [], exports: [], extension: true },
    };
    const keys = playground.packages.map((p) => p.key);
    expect(keys).toEqual(expect.arrayContaining(['content', 'publish']));
    const owners = [...playground.packages, docs];
    const found = findReaches(repo, owners, playground.hosts);
    expect(found.filter((r) => r.from === 'docs')).toEqual([]);
    // Content's tables named in docs' SQL are caught.
    const planted = 'const LIVE = `select * from content_items i join content_versions v on true`;';
    const caught = reachesIn(`${dir}/nav/planted.ts`, planted, owners, () => undefined);
    expect(caught.map((r) => `${r.line} ${r.kind} ${r.to}`)).toEqual([
      '1 sql content',
      '1 sql content',
    ]);
  });

  it('finds none in @buffcore/blog: it reaches content and identity through their public entries', () => {
    // The blog isn't in the playground's composition: hold its folder to the same rules.
    const dir = `${repo.replaceAll('\\', '/')}/packages/blog/src`;
    const blog: Owned = {
      ...{ key: 'blog', dir, entry: '@buffcore/blog', tables: [] },
      ...{ entities: [], exports: [], extension: true },
    };
    const keys = playground.packages.map((p) => p.key);
    expect(keys).toEqual(expect.arrayContaining(['content', 'identity', 'publish']));
    const owners = [...playground.packages, blog];
    const found = findReaches(repo, owners, playground.hosts);
    expect(found.filter((r) => r.from === 'blog')).toEqual([]);
    // Content's and identity's tables named in the blog's SQL are caught.
    const planted = [
      'const LIVE = `select * from content_versions`;',
      'const STAFF = `select name from users`;',
    ].join('\n');
    const caught = reachesIn(`${dir}/planted.ts`, planted, owners, () => undefined);
    expect(caught.map((r) => `${r.line} ${r.kind} ${r.to}`)).toEqual([
      '1 sql content',
      '2 sql identity',
    ]);
  });

  it('finds none in @buffcore/site: it reaches content through publish only', () => {
    // Site is in the playground's composition: its folder is held to the rules there, and a
    // content table named in its SQL is caught.
    const site = playground.packages.find((p) => p.key === 'site');
    expect(site?.dir).toMatch(/packages\/site\/src$/);
    expect(site?.tables).toEqual([]);
    const found = findReaches(repo, playground.packages, playground.hosts);
    expect(found.filter((r) => r.from === 'site')).toEqual([]);
    const planted = 'const LIVE = `select * from content_items i join publish_paths p on true`;';
    const caught = reachesIn(
      `${site?.dir}/kind/planted.ts`,
      planted,
      playground.packages,
      () => undefined,
    );
    expect(caught.map((r) => `${r.line} ${r.kind} ${r.to}`)).toEqual([
      '1 sql content',
      '1 sql publish',
    ]);
  });

  it("holds an extension to the rules too: its package's folder is in the map, marked", () => {
    const feedback = playground.packages.find((p) => p.key === 'feedback');
    expect(feedback?.dir).toMatch(/packages\/feedback\/src$/);
    expect(feedback?.tables).toEqual(['feedback_items']);
    const extensions = playground.packages.filter((p) => p.extension).map((p) => p.key);
    expect(extensions.sort()).toEqual([
      'affiliates',
      'feedback',
      'payments',
      'publish',
      'site',
      'waitlist',
    ]);
  });

  it("refuses the product's own imports of a package a cloud added, and none without the list", () => {
    const product = mkdtempSync(join(tmpdir(), 'ape-added-'));
    const file = (path: string, text: string) => {
      mkdirSync(dirname(join(product, path)), { recursive: true });
      writeFileSync(join(product, path), text);
    };
    file('apps/api/src/app.ts', "import { link } from '@cloud/link';\n");
    file('apps/admin/src/main.tsx', "\nimport '../../../vendor/link/admin.ts';\n");
    file('apps/app/src/shell.ts', "import { x } from './x.ts';\n");
    execFileSync('git', ['init', '-q'], { cwd: product });
    expect(addedReaches(product, product)).toEqual([]);
    file(
      '.ape/added.json',
      JSON.stringify({ link: { package: '@cloud/link', path: 'vendor/link' } }),
    );
    const found = addedReaches(product, product).map(
      (r) => `${r.file}:${r.line} ${r.kind} ${r.to}`,
    );
    expect(found).toEqual([
      'apps/admin/src/main.tsx:2 added link',
      'apps/api/src/app.ts:1 added link',
    ]);
    expect(addedReaches(product, product)[0]?.message).toContain(
      'which a cloud added from outside the repository (.ape/added.json): the product never imports one',
    );
    rmSync(product, { recursive: true, force: true });
  });
});
