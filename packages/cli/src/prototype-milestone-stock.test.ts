import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { modelled, releaseTags, stockList, templateEntries } from '../scripts/stock-list.ts';
import { create } from './commands/create.ts';
import { inputsUnchanged } from './commands/prototype/milestone-source.ts';
import stock from './commands/prototype/milestone-stock.json' with { type: 'json' };
import { isStock, stockPath } from './commands/prototype/milestone-stock.ts';
import { cleanup, commit, fixture, git, put } from './test/milestone-fixture.ts';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const template = (path: string) =>
  readFileSync(join(repo, 'packages/cli/templates/product', path), 'utf8');
const METRO = template('apps/app/metro.config.cjs');
const HOOK = template('.claude/hooks/format.mjs');
const LOCK = template('scripts/bootstrap-lock.mjs');
const listed = new Set(stock.files.map((entry) => JSON.stringify(entry)));
const dirs: string[] = [];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the stock toolchain list', () => {
  it("holds the template's toolchain files as they are now: regenerate it after a change", () => {
    const current = templateEntries(repo);
    expect(current.map((entry) => entry.path)).toEqual([
      '.claude/hooks/format.mjs',
      'apps/admin/vite.config.ts',
      'apps/admin/vitest.config.ts',
      'apps/api/vitest.config.ts',
      'apps/app/babel.config.cjs',
      'apps/app/metro.config.cjs',
      'apps/app/vitest.config.mts',
      'scripts/bootstrap-lock.mjs',
    ]);
    for (const entry of current)
      expect(
        listed.has(JSON.stringify(entry)),
        `run node scripts/stock-toolchain.mjs: ${entry.path}`,
      ).toBe(true);
  });

  it('is exactly what the generator writes from the template and every release tag', {
    timeout: 120_000,
  }, () => {
    if (!git(repo, 'tag', '--list', 'v*')) {
      // A shallow checkout (CI's default) has no tags: the template's files are listed and every
      // entry is a stock path. A full clone without tags is an error: fetch them.
      expect(git(repo, 'rev-parse', '--is-shallow-repository'), 'git fetch --tags').toBe('true');
      for (const entry of templateEntries(repo))
        expect(listed.has(JSON.stringify(entry))).toBe(true);
      for (const entry of stock.files) expect(stockPath(entry.path), entry.path).toBe(true);
      return;
    }
    const regenerated = stockList(repo);
    const tags = releaseTags(repo);
    if (!stock.tags.every((tag) => tags.includes(tag))) {
      // A clone with part of the history (a public repository holds only its own releases): every
      // entry it can regenerate is listed, and the full comparison runs where every tag is.
      for (const entry of regenerated) expect(listed.has(JSON.stringify(entry))).toBe(true);
      return;
    }
    expect(stock.files).toEqual(regenerated);
    // So an entry added by hand fails here.
    const added = { path: 'apps/app/metro.config.cjs', sha256: '0'.repeat(64) };
    expect([...stock.files, added]).not.toEqual(regenerated);
  });

  it.each([
    ['a source extension', `${METRO}config.resolver.sourceExts = ['x'];\n`],
    ['a custom block list', `${METRO}config.resolver.blockList = [/src/];\n`],
    ['a transformer', `${METRO}config.transformer.babelTransformerPath = './x.cjs';\n`],
    ['a resolver object', `${METRO}module.exports = { ...config, resolver: {} };\n`],
    ['another setting', `${METRO}config.cacheStores = [];\n`],
    ['a spread of the config', `${METRO}module.exports = { ...config, cacheVersion: '1' };\n`],
  ])('the generator refuses a Metro config with %s', (_name, text) => {
    expect(() => modelled('apps/app/metro.config.cjs', text)).toThrow(/does not cover/);
  });

  it('and takes the stock one', () => {
    expect(modelled('apps/app/metro.config.cjs', METRO).path).toBe('apps/app/metro.config.cjs');
  });
});

describe('a stock file is its exact bytes at its exact path', () => {
  const vite = template('apps/admin/vite.config.ts');
  const filled = (name: string, block = '44') =>
    vite.replaceAll('{{name}}', name).replaceAll('{{block}}', block);
  it.each([
    ['the metro config', 'apps/app/metro.config.cjs', METRO, true],
    [
      'a one-byte edit',
      'apps/app/metro.config.cjs',
      METRO.replace('react-dom', 'react-dum'),
      false,
    ],
    ['an extra import', 'apps/app/metro.config.cjs', `require('./more.cjs');\n${METRO}`, false],
    ['CRLF endings', 'apps/app/metro.config.cjs', METRO.replaceAll('\n', '\r\n'), false],
    ['another path', 'apps/web/metro.config.cjs', METRO, false],
    ['the root', 'metro.config.cjs', METRO, false],
    ['the vite config as created', 'apps/admin/vite.config.ts', filled('my-shop'), true],
    ['a name create refuses', 'apps/admin/vite.config.ts', filled("x' + y"), false],
    ['a block create refuses', 'apps/admin/vite.config.ts', filled('shop', '99'), false],
    [
      'two names',
      'apps/admin/vite.config.ts',
      vite.replace('{{name}}', 'one').replaceAll('{{name}}', 'two').replaceAll('{{block}}', '44'),
      false,
    ],
    ['the unfilled template', 'apps/admin/vite.config.ts', vite, false],
    ['the format hook', '.claude/hooks/format.mjs', HOOK, true],
    ['the format hook edited', '.claude/hooks/format.mjs', `${HOOK}\n`, false],
    ['the format hook elsewhere', 'scripts/format.mjs', HOOK, false],
    ['the lockfile script', 'scripts/bootstrap-lock.mjs', LOCK, true],
    ['the lockfile script elsewhere', 'apps/api/scripts/bootstrap-lock.mjs', LOCK, false],
  ])('%s', (_name, path, text, expected) => expect(isStock(path, text)).toBe(expected));
});

/**
 * Each of `names` installed as pnpm installs a registry package (a store folder linked from
 * `node_modules`), and the lockfile naming it, so R2 counts it as outside the product.
 */
function registry(root: string, names: Iterable<string>) {
  const keys: string[] = [];
  for (const name of names) {
    const key = `${name}@1.0.0`;
    const real = join(root, 'node_modules/.pnpm', key.replace('/', '+'), 'node_modules', name);
    mkdirSync(real, { recursive: true });
    mkdirSync(dirname(join(root, 'node_modules', name)), { recursive: true });
    symlinkSync(real, join(root, 'node_modules', name), 'junction');
    keys.push(key);
  }
  const entries = keys.map((key) => `  '${key}':\n    resolution: {integrity: sha512-AAAA}`);
  const snapshots = keys.map((key) => `  '${key}': {}`);
  const lock = ["lockfileVersion: '9.0'", 'packages:', ...entries, 'snapshots:', ...snapshots];
  put(root, 'pnpm-lock.yaml', `${lock.join('\n')}\n`);
}

/** A product with the template's real metro config, packages under node_modules, approved. */
function metroProduct(more: Record<string, string>) {
  const { root, repo } = fixture();
  const files = {
    '.gitignore': 'node_modules/\n',
    'apps/app/metro.config.cjs': METRO,
    'apps/api/src/app.ts': '\n',
    'src/helper.ts': '\n',
    'packages/svg/index.ts': '\n',
    ...more,
  };
  for (const [path, text] of Object.entries(files)) put(root, path, text);
  registry(root, ['expo', 'react-native-svg', 'react-native-svgx']);
  // The app's own copy is a workspace package in this repository: reaching it counts every edit.
  mkdirSync(join(root, 'apps/app/node_modules'), { recursive: true });
  symlinkSync(
    join(root, 'packages/svg'),
    join(root, 'apps/app/node_modules/react-native-svg'),
    'junction',
  );
  return { root, source: commit(repo) };
}

type Row = [name: string, files: Record<string, string>, edit: string, expected: unknown];
const screen = (spec: string) => ({ 'prototype/home.tsx': `import '${spec}';\n` });
/** The template's lockfile script and its words, in `folder`. */
const script = (folder: string) => ({
  [`${folder}/bootstrap-lock.mjs`]: LOCK,
  [`${folder}/bootstrap-lock.words.mjs`]: template('scripts/bootstrap-lock.words.mjs'),
});

describe("R2 models the template's metro resolver", () => {
  it.each<Row>([
    [
      'a backend edit keeps the grant',
      screen('react-native-svgx'),
      'apps/api/src/app.ts',
      'unchanged',
    ],
    [
      'a singleton resolves from the app',
      screen('react-native-svg'),
      'apps/api/src/app.ts',
      'revision',
    ],
    ['and its subpaths', screen('react-native-svg/css'), 'apps/api/src/app.ts', 'revision'],
    [
      'a module under the app that no import names (a route test)',
      { 'apps/app/src/app/home.test.tsx': "import '../../../../src/helper.ts';\n" },
      'src/helper.ts',
      'revision',
    ],
    ["the app's package.json", {}, 'apps/app/package.json', 'revision'],
    [
      'a byte-different config',
      { 'apps/app/metro.config.cjs': `${METRO}// mine\n` },
      'apps/api/src/app.ts',
      { blocked: [{ file: 'apps/app/metro.config.cjs', why: 'unread' }] },
    ],
    [
      "a product's own config",
      { 'apps/web/vite.config.ts': 'export default {};\n' },
      'apps/api/src/app.ts',
      { blocked: [{ file: 'apps/web/vite.config.ts', why: 'unread' }] },
    ],
    ['the stock lockfile script', script('scripts'), 'apps/api/src/app.ts', 'unchanged'],
    [
      'the stock lockfile script at another path',
      script('tools'),
      'apps/api/src/app.ts',
      { blocked: [{ file: 'tools/bootstrap-lock.mjs', why: 'disk' }] },
    ],
    [
      'a commented-out export of a file that is not there',
      { 'prototype/views.ts': "// export { OrdersView } from '../OrdersScreen.tsx';\n" },
      'apps/api/src/app.ts',
      'unchanged',
    ],
  ])('%s', { timeout: 60_000 }, (_name, files, edit, expected) => {
    const { root, source } = metroProduct(files);
    put(root, edit, 'changed\n');
    expect(inputsUnchanged(root, source)).toEqual(expected);
  });
});

/** Stand-ins for every package the product names, so its imports resolve under node_modules. */
function packages(root: string) {
  const names = new Set(['babel-preset-expo', 'react-native-unistyles', 'react-native-web']);
  for (const file of git(root, 'ls-files').split('\n')) {
    if (!/\.(?:[cm]?[jt]sx?|json)$/.test(file)) continue;
    const text = readFileSync(join(root, file), 'utf8');
    for (const match of text.matchAll(
      /(?:from\s*|import\s*\(?\s*|require\s*\(\s*|"main":\s*)['"]([^'"./][^'"]*)['"]/g,
    )) {
      const spec = match[1] as string;
      if (!spec.startsWith('node:'))
        names.add(
          spec
            .split('/')
            .slice(0, spec.startsWith('@') ? 2 : 1)
            .join('/'),
        );
    }
  }
  registry(root, names);
}

describe('a product made from the template', () => {
  it('keeps the grant for a backend edit, and counts what its app bundles', {
    timeout: 180_000,
  }, async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const root = mkdtempSync(join(tmpdir(), 'ape-stock-'));
    dirs.push(root);
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    await create('demo', { here: true });
    vi.mocked(process.cwd).mockRestore();
    const babel = 'apps/app/babel.config.cjs';
    expect(isStock(babel, readFileSync(join(root, babel), 'utf8'))).toBe(true);
    // The product exactly as created, nothing removed or rewritten, with its packages installed
    // (and the lockfile its first install commits).
    git(root, 'add', '-A');
    packages(root);
    git(root, 'add', '-A');
    git(
      root,
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=person@example.test',
      'commit',
      '-qm',
      'base',
    );
    const source = git(root, 'rev-parse', 'HEAD');
    const after = (edit: () => void) => {
      edit();
      const verdict = inputsUnchanged(root, source);
      execFileSync('git', ['checkout', '-q', '--', '.'], { cwd: root });
      execFileSync('git', ['clean', '-fdq'], { cwd: root });
      return verdict;
    };
    expect(after(() => appendFileSync(join(root, 'apps/api/src/app.ts'), '\n'))).toBe('unchanged');
    expect(after(() => put(root, 'apps/app/src/app/home.test.tsx', '\n'))).toBe('revision');
    // Approved with an edited metro config and lockfile script, both are the product's own: R2
    // cannot follow the resolver, and the script reads the disk. Each is named, with why.
    appendFileSync(join(root, 'apps/app/metro.config.cjs'), '// own\n');
    appendFileSync(join(root, 'scripts/bootstrap-lock.mjs'), '// own\n');
    git(root, '-c', 'user.name=F', '-c', 'user.email=f@example.test', 'commit', '-qam', 'own');
    const own = git(root, 'rev-parse', 'HEAD');
    appendFileSync(join(root, 'apps/api/src/app.ts'), '\n');
    expect(inputsUnchanged(root, own)).toEqual({
      blocked: [
        { file: 'apps/app/metro.config.cjs', why: 'unread' },
        { file: 'scripts/bootstrap-lock.mjs', why: 'disk' },
      ],
    });
  });
});
