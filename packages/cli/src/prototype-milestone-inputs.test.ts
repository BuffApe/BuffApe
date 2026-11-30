import { afterEach, describe, expect, it } from 'vitest';
import { prepareApproval } from './commands/prototype/final-approval.ts';
import { cleanup, commit, fixture, put, save, version } from './test/milestone-fixture.ts';

afterEach(cleanup);

/** A prototype of `files`, approved at their commit, then `edit` applied live: the R2 outcome. */
async function outcome(files: Record<string, string>, edit: [string, string]) {
  const { root, repo } = fixture();
  for (const [path, text] of Object.entries(files)) put(root, path, text);
  const source = commit(repo);
  save(root, [version(source)]);
  put(root, edit[0], edit[1]);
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

type Row = [name: string, files: Record<string, string>, edit: [string, string], expected: string];
/** Every row runs and reports its own miss. */
const each = async (rows: Row[]) => {
  for (const [name, files, edit, expected] of rows)
    expect.soft(await outcome(files, edit), name).toBe(expected);
};
const P = 'prototype.fullSnapshot';
const R = (file: string) => `prototype.inputsResolver ${file}`;
const touch = (path: string): [string, string] => [path, 'changed\n'];
const api = touch('src/api.ts');
const home = (text: string, more: Record<string, string> = {}) => ({
  'prototype/home.tsx': text,
  ...more,
});
const cjs = (text: string) => ({ 'prototype/home.cjs': text, 'src/x.cjs': '\n' });
const page = (html: string, more: Record<string, string> = {}) => ({
  'prototype/index.html': html,
  ...more,
});

describe('R2 reads only the file kinds and forms it understands', () => {
  it('a file kind it does not understand, or a toolchain configuration, blocks by name', {
    timeout: 240_000,
  }, async () => {
    await each([
      [
        'scss @use',
        home("import './home.scss';\n", {
          'prototype/home.scss': "@use '../src/theme';\n",
          'src/theme.scss': 'a{}\n',
        }),
        touch('src/theme.scss'),
        R('prototype/home.scss'),
      ],
      [
        'less',
        home("import './home.less';\n", { 'prototype/home.less': 'a{}\n' }),
        api,
        R('prototype/home.less'),
      ],
      ['vue', home('\n', { 'prototype/Card.vue': '<template />\n' }), api, R('prototype/Card.vue')],
      [
        'mdx',
        {
          'prototype/page.mdx': "import { f } from '../src/format';\n\n# Hi {f}\n",
          'src/format.ts': '\n',
        },
        touch('src/format.ts'),
        R('prototype/page.mdx'),
      ],
      [
        'md with an import line',
        { 'prototype/notes.md': "import x from '../src/x'\n\n# Notes\n" },
        api,
        R('prototype/notes.md'),
      ],
      [
        '.babelrc.js alias',
        home('\n', { '.babelrc.js': "module.exports = { plugins: [['module-resolver', {}]] };\n" }),
        api,
        R('.babelrc.js'),
      ],
      [
        'babel.config.json',
        home('\n', { 'babel.config.json': '{}\n' }),
        api,
        R('babel.config.json'),
      ],
      [
        'postcss.config.cjs',
        home('\n', { 'postcss.config.cjs': 'module.exports = {};\n' }),
        api,
        R('postcss.config.cjs'),
      ],
      [
        'tailwind.config.ts content globs',
        home('\n', { 'tailwind.config.ts': "export default { content: ['./src/**/*.tsx'] };\n" }),
        api,
        R('tailwind.config.ts'),
      ],
      [
        'metro.config.cjs custom resolver',
        home('\n', { 'apps/app/metro.config.cjs': 'module.exports = { resolver: {} };\n' }),
        api,
        R('apps/app/metro.config.cjs'),
      ],
      ['.swcrc', home('\n', { '.swcrc': '{}\n' }), api, R('.swcrc')],
      [
        'unknown extension',
        home('\n', { 'prototype/notes.xyz': 'x\n' }),
        api,
        R('prototype/notes.xyz'),
      ],
    ]);
  });

  it('tsconfigs and package manifests are followed, or block on a remap', {
    timeout: 240_000,
  }, async () => {
    await each([
      [
        'tsconfig extends into src',
        home('\n', {
          'tsconfig.json': '{"extends":"./src/tsconfig.base.json"}\n',
          'src/tsconfig.base.json': '{}\n',
        }),
        touch('src/tsconfig.base.json'),
        P,
      ],
      [
        'tsconfig with comments and a trailing comma',
        home('\n', {
          'tsconfig.json':
            '{\n  // shared\n  "extends": "./src/base", /* here */\n  "include": ["src",],\n}\n',
          'src/base.json': '{}\n',
        }),
        touch('src/base.json'),
        P,
      ],
      [
        'tsconfig references',
        home('\n', {
          'tsconfig.json': '{"references":[{"path":"./src"}]}\n',
          'src/tsconfig.json': '{}\n',
        }),
        touch('src/tsconfig.json'),
        P,
      ],
      [
        'tsconfig paths',
        home('\n', { 'tsconfig.json': '{"compilerOptions":{"paths":{"x":["./src/x.ts"]}}}\n' }),
        api,
        R('tsconfig.json'),
      ],
      [
        'an extended tsconfig with baseUrl',
        home('\n', {
          'tsconfig.json': '{"extends":"./src/tsconfig.base.json"}\n',
          'src/tsconfig.base.json': '{"compilerOptions":{"baseUrl":"."}}\n',
        }),
        api,
        R('src/tsconfig.base.json'),
      ],
      [
        'package main',
        home('\n', { 'package.json': '{"main":"./src/main.ts"}\n', 'src/main.ts': '\n' }),
        touch('src/main.ts'),
        P,
      ],
      [
        'package exports',
        home('\n', {
          'package.json': '{"exports":{".":{"import":"./src/main.ts"}}}\n',
          'src/main.ts': '\n',
        }),
        touch('src/main.ts'),
        P,
      ],
      [
        'package browser remap',
        home('\n', { 'package.json': '{"browser":{"./a.js":"./src/b.js"}}\n' }),
        api,
        R('package.json'),
      ],
      [
        'package exports pattern',
        home('\n', { 'package.json': '{"exports":{"./*":"./src/*.ts"}}\n' }),
        api,
        R('package.json'),
      ],
      [
        'a plain package manifest',
        home('\n', { 'package.json': '{"name":"p","private":true,"scripts":{"dev":"x"}}\n' }),
        api,
        'granted',
      ],
    ]);
  });

  it('code forms: every specifier is a plain literal, or the file blocks', {
    timeout: 240_000,
  }, async () => {
    await each([
      [
        'member require',
        cjs("const x = process.mainModule.require('../src/x.cjs');\n"),
        api,
        R('prototype/home.cjs'),
      ],
      // A comment is no part of the call: the tokenizer reads the literal it names.
      ['require with a comment', cjs("require /* x */ ('../src/x.cjs');\n"), touch('src/x.cjs'), P],
      [
        'require with a comment, unrelated edit',
        cjs("require /* x */ ('../src/x.cjs');\n"),
        api,
        'granted',
      ],
      [
        'bracket require',
        cjs("const x = module['require']('../src/x.cjs');\n"),
        api,
        R('prototype/home.cjs'),
      ],
      [
        'line continuation',
        home("import { helper } from '../src/hel\\\nper';\n", { 'src/helper.ts': '\n' }),
        touch('src/helper.ts'),
        R('prototype/home.tsx'),
      ],
      [
        'an escape in a specifier',
        home("import { helper } from '..\\x2fsrc/helper';\n", { 'src/helper.ts': '\n' }),
        touch('src/helper.ts'),
        R('prototype/home.tsx'),
      ],
      [
        'a comment inside import()',
        home("export const x = () => import(/* chunk */ '../src/x');\n"),
        api,
        R('prototype/home.tsx'),
      ],
      ['eval', home("export const x = eval('1');\n"), api, R('prototype/home.tsx')],
      [
        'a worker by path',
        home("export const w = new Worker('./w.js');\n"),
        api,
        R('prototype/home.tsx'),
      ],
      [
        'a cast import.meta url',
        home('export const u = (import.meta as { url: string }).url;\n'),
        api,
        R('prototype/home.tsx'),
      ],
      [
        'import.meta.dirname',
        home('export const d = import.meta.dirname;\n'),
        api,
        R('prototype/home.tsx'),
      ],
      [
        'reading the disk',
        home("import { readFileSync } from 'node:fs';\nexport const r = readFileSync;\n"),
        api,
        R('prototype/home.tsx'),
      ],
      ['__dirname', cjs("const p = __dirname + '/../src/x.cjs';\n"), api, R('prototype/home.cjs')],
      [
        'a platform file beside the plain one',
        home("import { f } from '../src/format';\n", {
          'src/format.ts': '\n',
          'src/format.web.ts': '\n',
        }),
        touch('src/format.web.ts'),
        P,
      ],
      [
        'a platform index file',
        home("import { f } from '../src/format';\n", { 'src/format/index.native.tsx': '\n' }),
        touch('src/format/index.native.tsx'),
        P,
      ],
      // No-X cases: prose, a typed env read and a file's own `require` binding are not imports.
      [
        'prose',
        home("export const s = ['Choose a file to import.', 'These actions require a person.'];\n"),
        api,
        'granted',
      ],
      [
        'a typed env read',
        home('export const e = (import.meta as { env?: object }).env;\n'),
        api,
        'granted',
      ],
      [
        'its own require',
        home("const require = { mode: 'x' };\nexport const a = { p: require, ...require };\n"),
        api,
        'granted',
      ],
    ]);
  });

  it('styles and pages: composes, inline scripts and SVG are followed; maps and bases block', {
    timeout: 240_000,
  }, async () => {
    const styled = (css: string) =>
      home("import s from './home.module.css';\nexport default s;\n", {
        'prototype/home.module.css': css,
        'src/base.module.css': '.b{}\n',
      });
    await each([
      [
        'composes from',
        styled(".a { composes: b from '../src/base.module.css'; }\n"),
        touch('src/base.module.css'),
        P,
      ],
      [
        '@value from',
        styled("@value b from '../src/base.module.css';\n"),
        touch('src/base.module.css'),
        P,
      ],
      [
        'composes, unrelated edit',
        styled(".a { composes: b from '../src/base.module.css'; }\n"),
        api,
        'granted',
      ],
      [
        'an inline module script',
        page('<script type="module">import "../src/main.ts";</script>\n', { 'src/main.ts': '\n' }),
        touch('src/main.ts'),
        P,
      ],
      [
        'a quoted ">" before the source',
        page('<img alt="a > b" src="../src/x.png">\n', { 'src/x.png': 'x' }),
        touch('src/x.png'),
        P,
      ],
      [
        'an import map',
        page('<script type="importmap">{"imports":{}}</script>\n'),
        api,
        R('prototype/index.html'),
      ],
      ['a base element', page('<base href="../src/">\n'), api, R('prototype/index.html')],
      [
        'an unquoted source',
        page('<script src=../src/main.ts></script>\n'),
        api,
        R('prototype/index.html'),
      ],
      [
        'srcset',
        page('<img srcset="../src/a.png 1x, ../src/b.png 2x">\n', {
          'src/a.png': 'a',
          'src/b.png': 'b',
        }),
        touch('src/b.png'),
        P,
      ],
      [
        'an SVG image',
        home('\n', {
          'prototype/logo.svg': '<svg><image href="../src/pic.png"/></svg>\n',
          'src/pic.png': 'x',
        }),
        touch('src/pic.png'),
        P,
      ],
      [
        'a listed folder is read as bytes, not scanned',
        home("export const dir = new URL('../src/fixtures/', import.meta.url);\n", {
          'src/fixtures/a.scss': 'a{}\n',
        }),
        touch('src/fixtures/a.scss'),
        P,
      ],
      [
        'a listed folder, unrelated edit',
        home("export const dir = new URL('../src/fixtures/', import.meta.url);\n", {
          'src/fixtures/a.scss': 'a{}\n',
        }),
        api,
        'granted',
      ],
      // No-X cases: data, assets, documents and plain Markdown among the protected files.
      [
        'leaves',
        home('\n', {
          '.gitignore': 'dist/\n',
          Dockerfile: 'FROM node\n',
          '.github/workflows/ci.yml': 'on: push\n',
          '.githooks/pre-commit': '#!/bin/sh\n',
          'prototype/logo.png': 'x',
          'app.json': '{}\n',
          '.env.example': 'X=1\n',
          'design/DESIGN.md': "# Design\n\n```ts\nimport x from '../src/x';\n```\n",
        }),
        api,
        'granted',
      ],
    ]);
  });
});
