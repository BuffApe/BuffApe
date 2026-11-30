import { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prepareApproval } from './commands/prototype/final-approval.ts';
import { t } from './commands/prototype/messages.ts';
import { cleanup, commit, fixture, put, save, version } from './test/milestone-fixture.ts';

vi.setConfig({ testTimeout: 90_000 });
afterEach(cleanup);

/**
 * A1 NICE (0.8.19): each row is a prototype approved at its commit, then one edit: the outcome
 * says whether the approval is kept (`granted`), the edit counts as a design edit (P), or the scan
 * blocks (R: the file it names). `files` sit under the product folder, `above` under the repository
 * root when the product is a subfolder. Every row only makes the reader more conservative.
 */
type Edit = { path: string; above?: boolean };
async function outcome(
  files: Record<string, string>,
  edit: Edit,
  above: Record<string, string> = {},
) {
  const sub = Object.keys(above).length || edit.above ? 'apps/shop' : '';
  const { root, repo } = fixture(['C-001'], sub);
  for (const [path, text] of Object.entries(above)) put(repo, path, text);
  for (const [path, text] of Object.entries(files)) put(root, path, text);
  const source = commit(repo);
  save(root, [version(source)]);
  put(edit.above ? repo : root, edit.path, 'changed\n');
  const { result } = await prepareApproval({
    purpose: 'build',
    scope: { change: 'C-001' },
    root,
    authority: { mode: 'local', signer: { by: 'second@example.test' } },
  });
  if (!('sentence' in result)) return result.kind;
  const file = result.sentence.values?.file;
  return file ? `${result.sentence.key} ${file}` : result.sentence.key;
}

type Row = [
  name: string,
  files: Record<string, string>,
  edit: string,
  expected: string,
  above?: Record<string, string>,
];
const each = async (rows: Row[]) => {
  for (const [name, files, edit, expected, above] of rows)
    expect.soft(await outcome(files, { path: edit }, above), name).toBe(expected);
};
const P = 'prototype.fullSnapshot';
const R = (file: string) => `prototype.inputsResolver ${file}`;
const api = 'src/api.ts';
const home = (text: string, more: Record<string, string> = {}) => ({
  'prototype/home.tsx': text,
  ...more,
});
const cjs = (text: string, more: Record<string, string> = {}) => ({
  'prototype/home.cjs': text,
  'src/x.cjs': '\n',
  ...more,
});
const data = (json: string, more: Record<string, string> = {}) => ({
  'prototype/scenes.json': json,
  'src/home.ts': 'export const home = 1;\n',
  ...more,
});
const sheet = (css: string, more: Record<string, string> = {}) => ({
  'prototype/theme.css': css,
  'src/base.css': '.b{}\n',
  'src/plugin.js': 'module.exports = {};\n',
  'src/x.png': 'x',
  'src/my file.png': 'x',
  ...more,
});

describe('item 1: a JSON data file that names files makes them inputs', () => {
  it('follows a path in a key or a value, with comments, escapes, a folder or a chain', async () => {
    const lone = '{ "scene": "../src/home.ts" }\n';
    await each([
      ['a value', data(lone), 'src/home.ts', P],
      ['a key', data('{ "../src/home.ts": 1 }\n'), 'src/home.ts', P],
      [
        'comments and a trailing comma',
        data('{\n // a\n "a": ["../src/home.ts",],\n}\n'),
        'src/home.ts',
        P,
      ],
      ['an escaped slash', data('{ "scene": "..\\/src\\/home.ts" }\n'), 'src/home.ts', P],
      ['a bare path from the file folder', data('{ "scene": "../src/home.ts" }'), 'src/home.ts', P],
      [
        'a folder',
        data('{ "dir": "../src/data/" }\n', { 'src/data/a.ts': 'export {};\n' }),
        'src/data/a.ts',
        P,
      ],
      [
        'a file that names another',
        data('{ "next": "../src/next.json" }\n', { 'src/next.json': '{"f":"./home.ts"}\n' }),
        'src/home.ts',
        P,
      ],
      // No-X cases: a string that names nothing, a URL, a machine path, text and numbers.
      ['a path that names nothing', data('{ "scene": "../src/none.ts" }\n'), api, 'granted'],
      [
        'strings that are no path',
        data(
          '{ "u": "https://example.test/a.png", "r": "/api/users", "t": "a b/c d", "d": "2026/11/01" }\n',
        ),
        api,
        'granted',
      ],
      ['a path, unrelated edit', data('{ "scene": "../src/home.ts" }\n'), api, 'granted'],
      ['plain data', data('{ "title": "Home", "items": [1, 2, { "k": "v" }] }\n'), api, 'granted'],
    ]);
  });

  it('blocks a path out of the repository, and a file that is not JSON', async () => {
    await each([
      [
        'out of the repository',
        data('{ "x": "../../out/a.png" }\n'),
        api,
        R('prototype/scenes.json'),
      ],
      ['not JSON', data('scene: ../src/home.ts\n'), api, R('prototype/scenes.json')],
      ['empty', data(''), api, R('prototype/scenes.json')],
    ]);
  });
});

describe('item 2: CSS at-rules that pull a file in', () => {
  it('follows @plugin, @config, @reference and @source, in any letter case', async () => {
    await each([
      ['@plugin', sheet('@plugin "../src/plugin.js";\n'), 'src/plugin.js', P],
      ['@reference', sheet('@reference "../src/base.css";\n'), 'src/base.css', P],
      [
        '@source folder',
        sheet('@source "../src/ui";\n', { 'src/ui/a.tsx': 'export const a = 1;\n' }),
        'src/ui/a.tsx',
        P,
      ],
      [
        '@config reaches a toolchain file',
        sheet('@config "../src/tailwind.config.js";\n', { 'src/tailwind.config.js': '{}\n' }),
        api,
        R('src/tailwind.config.js'),
      ],
      ['an unresolved package', sheet('@plugin "some-package";\n'), api, R('prototype/theme.css')],
      ['@IMPORT', sheet('@IMPORT "../src/base.css";\n'), 'src/base.css', P],
      ['URL(…)', sheet('a { background: URL(../src/x.png); }\n'), 'src/x.png', P],
      [
        'a quoted url with a space',
        sheet('a { background: url("../src/my file.png"); }\n'),
        'src/my file.png',
        P,
      ],
      ['IMAGE-SET', sheet('a { background: IMAGE-SET("../src/x.png" 1x); }\n'), 'src/x.png', P],
      // Pins: already followed on main.
      ['@import', sheet('@import "../src/base.css";\n'), 'src/base.css', P],
      ['url()', sheet('a { background: url(../src/x.png); }\n'), 'src/x.png', P],
      // No-X cases.
      ['@plugin, unrelated edit', sheet('@plugin "../src/plugin.js";\n'), api, 'granted'],
      [
        'a remote import',
        sheet('@import url(https://fonts.example.test/a.css);\n'),
        api,
        'granted',
      ],
      ['a data url', sheet('a { background: url(data:image/png;base64,AAAA); }\n'), api, 'granted'],
    ]);
  });
});

describe('item 3: a toolchain configuration above the product', () => {
  const shop = home('export const home = 1;\n');
  it('blocks while one exists, and counts a change to it', async () => {
    for (const name of [
      'postcss.config.js',
      'babel.config.js',
      'tailwind.config.ts',
      '.babelrc',
      'vite.config.ts',
    ]) {
      const above = { [name]: 'export default {};\n' };
      expect.soft(await outcome(shop, { path: api }, above), `${name} exists`).toBe(R(name));
      expect
        .soft(await outcome(shop, { path: name, above: true }, above), `${name} edited`)
        .toBe(P);
    }
    const middle = { 'apps/postcss.config.cjs': 'module.exports = {};\n' };
    expect(await outcome(shop, { path: api }, middle)).toBe(R('apps/postcss.config.cjs'));
  });

  it('leaves a configuration beside the product, or one that is no toolchain, alone', async () => {
    const other = { 'apps/other/postcss.config.js': 'module.exports = {};\n' };
    expect(await outcome(shop, { path: api }, other)).toBe('granted');
    const notes = { 'NOTES.md': '# Notes\n', 'scripts/release.mjs': 'export {};\n' };
    expect(await outcome(shop, { path: api }, notes)).toBe('granted');
    // The ancestor manifests are still protected roots, as before.
    expect(
      await outcome(shop, { path: 'package.json', above: true }, { 'package.json': '{}\n' }),
    ).toBe(P);
  });
});

describe('item 4: plan files other than the roadmap, the changes and the rules are inputs', () => {
  it('counts an edit to the brief, the journeys and the structure', async () => {
    const plan = {
      'plan/brief.md': '# Brief\n',
      'plan/journeys.md': '# Journeys\n',
      'plan/structure.md': '# Structure\n',
    };
    await each([
      ['brief', home('\n', plan), 'plan/brief.md', P],
      ['journeys', home('\n', plan), 'plan/journeys.md', P],
      ['structure', home('\n', plan), 'plan/structure.md', P],
      ['a backend edit beside them', home('\n', plan), api, 'granted'],
    ]);
  });
});

describe('item 5: builtin module names', () => {
  const lib = { 'packages/events/index.js': 'module.exports = {};\n' };
  async function shadow(spec: string) {
    const { root, repo } = fixture(['C-001'], 'product');
    put(repo, '.gitignore', 'node_modules/\n');
    for (const [path, text] of Object.entries(lib)) put(repo, path, text);
    put(
      root,
      'prototype/home.tsx',
      `import { EventEmitter } from '${spec}';\nexport const e = EventEmitter;\n`,
    );
    mkdirSync(join(root, 'node_modules'), { recursive: true });
    symlinkSync(join(repo, 'packages/events'), join(root, 'node_modules/events'), 'junction');
    const source = commit(repo);
    save(root, [version(source)]);
    put(repo, 'packages/events/index.js', 'changed\n');
    const { result } = await prepareApproval({
      purpose: 'build',
      scope: { change: 'C-001' },
      root,
      authority: { mode: 'local', signer: { by: 'second@example.test' } },
    });
    return 'sentence' in result ? result.sentence.key : result.kind;
  }

  it('is no package and no file: a plain builtin reaches nothing', async () => {
    const builtins =
      "import { join } from 'node:path';\nimport { EventEmitter } from 'events';\nimport { isDate } from 'util/types';\nimport test from 'node:test';\nexport const b = [join, EventEmitter, isDate, test];\n";
    await each([['builtins', home(builtins), api, 'granted']]);
  });

  it('an installed package that shadows a builtin name is judged as a package', async () => {
    expect(await shadow('events')).toBe(P);
    expect(await shadow('events/')).toBe(P);
    // `node:` is always the builtin.
    expect(await shadow('node:events')).toBe('granted');
  });
});

describe('item 6: forms that load or run code no import names block', () => {
  it('each hidden form blocks the file', async () => {
    const forms: [string, string][] = [
      ['an aliased eval', 'const run = eval;\nexport const x = run("1");\n'],
      ['an indirect eval', 'export const x = (0, eval)("1");\n'],
      ['eval by a string key', 'export const x = globalThis["eval"]("1");\n'],
      ['an aliased Function', 'const F = Function;\nexport const x = new F("return 1")();\n'],
      ['Function by a string key', 'export const x = globalThis["Function"]("return 1")();\n'],
      ['a function constructor', 'export const x = (() => 1).constructor("return 2")();\n'],
      [
        'the constructor of a constructor',
        'export const x = [].constructor.constructor("return 1")();\n',
      ],
      ['the module loader', "import Module from 'module';\nexport const m = Module;\n"],
      ['a native addon', 'export const x = process.dlopen;\n'],
      ['importScripts', 'export const x = importScripts;\n'],
      ['a timer given a string', 'export const t = setTimeout("run()", 0);\n'],
      ['a worker from a variable', 'export const w = new Worker(workerUrl);\n'],
      // Pins: refused on main too.
      ['a direct eval', 'export const x = eval("1");\n'],
      ['new Function', 'export const x = new Function("return 1")();\n'],
      [
        'vm.runInThisContext',
        "import vm from 'node:vm';\nexport const x = vm.runInThisContext('1');\n",
      ],
      ['a computed import', 'export const x = (name: string) => import(name);\n'],
      // biome-ignore lint/suspicious/noTemplateCurlyInString: source text, not a template
      ['an import with a template', 'export const x = (n: string) => import(`./${n}`);\n'],
      ['import.meta.glob with a variable', 'export const x = import.meta.glob(pattern);\n'],
      ['import.meta.glob with a literal', "export const x = import.meta.glob('../src/*.ts');\n"],
      ['import.meta.resolve', "export const x = import.meta.resolve('../src/api.ts');\n"],
      ['a literal worker', "export const w = new Worker('./w.js');\n"],
    ];
    for (const [name, code] of forms)
      expect.soft(await outcome(home(code), { path: api }), name).toBe(R('prototype/home.tsx'));
  });

  it('each hidden require form blocks the file', async () => {
    const forms: [string, string][] = [
      ['var require keeps the injected one', 'var require;\nconst x = require(process.env.X);\n'],
      ['a computed require', 'const x = require(process.env.X);\n'],
      ['require.resolve', "const x = require.resolve('../src/x.cjs');\n"],
      ['require.context', "const x = require.context('../src', true);\n"],
      ['createRequire', "const r = require('node:module').createRequire(__filename);\n"],
    ];
    for (const [name, code] of forms)
      expect.soft(await outcome(cjs(code), { path: api }), name).toBe(R('prototype/home.cjs'));
  });

  it('no-X cases: the words in a string or a comment, a worker from a literal URL', async () => {
    await each([
      [
        'words',
        home("// eval and Function here\nexport const s = ['a Function', 'run eval now'];\n"),
        api,
        'granted',
      ],
      [
        'a worker from a literal URL',
        home("export const w = new Worker(new URL('../src/w.ts', import.meta.url));\n", {
          'src/w.ts': 'export {};\n',
        }),
        api,
        'granted',
      ],
    ]);
  });
});

describe('item 7: URL imports that name a file or folder in the repository', () => {
  it('blocks a file:, data: or http(s): import, and a computed or file: new URL', async () => {
    const forms: [string, string][] = [
      ['a file: import', "import x from 'file:///work/src/api.ts';\nexport const y = x;\n"],
      ['a file: dynamic import', "export const x = () => import('file:///work/src/api.ts');\n"],
      [
        'a data: import',
        "export const x = () => import('data:text/javascript,export default 1');\n",
      ],
      ['an https import', "export const x = () => import('https://cdn.example.test/a.js');\n"],
      ['an http import', "import 'http://cdn.example.test/a.js';\n"],
      [
        'a file: new URL',
        "export const u = new URL('file:///work/src/api.ts', import.meta.url);\n",
      ],
      ['a computed new URL', 'export const u = (n: string) => new URL(n, import.meta.url);\n'],
    ];
    for (const [name, code] of forms)
      expect.soft(await outcome(home(code), { path: api }), name).toBe(R('prototype/home.tsx'));
    expect(
      await outcome(sheet('a { background: url(file:///work/src/x.png); }\n'), { path: api }),
    ).toBe(R('prototype/theme.css'));
  });

  it('a relative new URL names a scanned file or a folder of inputs; an external one reads nothing', async () => {
    await each([
      [
        'a file',
        home("export const u = new URL('../src/api.ts', import.meta.url);\n", {
          [api]: 'export {};\n',
        }),
        api,
        P,
      ],
      [
        'a folder',
        home("export const u = new URL('../src/', import.meta.url);\n", { [api]: 'export {};\n' }),
        api,
        P,
      ],
      [
        'an external URL',
        home("export const u = new URL('https://example.test/a', import.meta.url);\n"),
        api,
        'granted',
      ],
    ]);
  });
});

describe('item 9: more files than the scan reads', () => {
  it('the refusal says so, with the limit', async () => {
    const files: Record<string, string> = {};
    for (let index = 0; index < 5_001; index++) files[`prototype/data/${index}.txt`] = 'x\n';
    const { root, repo } = fixture();
    for (const [path, text] of Object.entries(files)) put(root, path, text);
    const source = commit(repo);
    save(root, [version(source)]);
    put(root, api, 'changed\n');
    const { result } = await prepareApproval({
      purpose: 'build',
      scope: { change: 'C-001' },
      root,
      authority: { mode: 'local', signer: { by: 'second@example.test' } },
    });
    if (!('sentence' in result)) throw new Error(result.kind);
    expect(result.sentence.key).toBe('prototype.inputsLarge');
    expect(result.sentence.values).toEqual({ limit: '5,000' });
    const words = t('prototype.inputsLarge', result.sentence.values);
    expect(words).toContain('more files than the approval check can read');
    expect(words).toContain('5,000');
    expect(words).not.toMatch(/[<>]/);
  });
});
