import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CONSOLE_LANGUAGES } from '@buffcore/i18n';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runningCli } from './bundled.ts';
import { builtPage, pageChunk, writeBuiltPage } from './commands/ui/page.ts';
import { pageChunk as served } from './commands/ui/server.ts';

// What the console and the studio load at start holds English alone. This guard builds both (the
// console's entry and the studio's page.js, each with the chunks it imports statically) and looks
// for every other language's catalog strings in what a browser loads first, and for letters of
// another script. Only these may be there, each a recorded limit:
//  - the nine languages' names in their own words, for the language picker;
//  - BuffCore's own Spanish (errors, validation): `createI18n` builds it in beside English;
//  - the studio chat's Spanish questions (`questions.es.json`): it reads a request sent in English
//    or Spanish;
//  - the studio's four Spanish approval words (`workbench-approval.es.ts`): the contracts' approval
//    module carries both languages for the terminal, so a bundler shares it with the Spanish chunk;
//  - zod's own error messages in its locales (a library's, not BuffCore's): other-script letters
//    count only outside them;
//  - the pseudo-locale's padding letter (`漢`, `en-XC`'s stand-in for longer Chinese text).
const packages = resolve(import.meta.dirname, '../..');
const others = CONSOLE_LANGUAGES.filter((code) => code !== 'en');
/** A language's own file: `<code>.ts|json` or `<name>.<code>.ts|json` (the loaders in `lang/` too). */
const languageFile = new RegExp(`(^|\\.)(${others.join('|')})\\.(ts|json)$`);

/** An English source file: `en.ts` or `<name>.en.ts`. Each holds strings alone, importing nothing. */
const englishFile = /(^|\.)en\.ts$/;

function filesIn(dir: string, kind: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : filesIn(path, kind);
    return kind.test(name) && !name.includes('.test.') ? [path] : [];
  });
}

const read = async (file: string): Promise<Record<string, unknown>> =>
  file.endsWith('.json')
    ? JSON.parse(readFileSync(file, 'utf8'))
    : (await import(pathToFileURL(file).href)).default;

/** esbuild writes `í` as `\xED` and `’` as `\u2019`: the text as a person would read it. */
const decode = (code: string) =>
  code
    .replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/\\n/g, '\n')
    .replace(/\\(["'`\\])/g, '$1');

/** Runs of letters of the console's other scripts: Cyrillic, kana, Han and Hangul. */
const otherScript = /[\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g;

/** zod's locales' source: its messages in other languages, which a bundle of zod may carry. */
function zodLocales(): string {
  const zod = dirname(createRequire(join(packages, 'admin-shell/package.json')).resolve('zod'));
  const dir = join(zod, 'v4', 'locales');
  return readdirSync(dir)
    .filter((name) => name.endsWith('.js'))
    .map((name) => readFileSync(join(dir, name), 'utf8'))
    .join('\n');
}

/** Every catalog string of another language, and the allowed ones (see above). */
async function catalogs() {
  const english = new Set<string>();
  const strings = new Map<string, string>();
  const allowed: string[] = others.map(
    (code) => new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code,
  );
  allowed.push('漢');
  const roots = ['admin-shell/src', 'i18n/src', 'contracts/src'].map((dir) => join(packages, dir));
  for (const root of roots) {
    for (const file of filesIn(root, englishFile)) {
      for (const text of Object.values(await read(file))) english.add(String(text));
    }
    for (const file of filesIn(root, languageFile)) {
      const name = relative(packages, file).replaceAll('\\', '/');
      const values = Object.values(await read(file)).filter((v) => typeof v === 'string');
      if (
        name === 'i18n/src/locales/es.json' ||
        name.endsWith('/questions.es.json') ||
        name.endsWith('/workbench-approval.es.ts')
      ) {
        allowed.push(...values);
      }
      for (const text of values) strings.set(text, name);
    }
  }
  // A string another language keeps as in English, or too short to tell apart from code, is no sign.
  const telling = [...strings].filter(
    ([text]) => text.length >= 8 && !english.has(text) && /[\s\u0080-\uffff]/.test(text),
  );
  return { telling, allowed: allowed.sort((a, b) => b.length - a.length) };
}

/** The entry and every chunk it imports statically (never `import()`): what a browser loads at start. */
function atStart(entry: string, chunk: (name: string) => string | undefined): string {
  const texts = [entry];
  const seen = new Set<string>();
  for (let i = 0; i < texts.length; i++) {
    const statements = (texts[i] as string).matchAll(
      /(?:import|export)\s*(?:[\w$*{},\s]*from\s*)?["']\.\/(?:chunks\/)?([\w-]+\.js)["']/g,
    );
    for (const [, name = ''] of statements) {
      if (seen.has(name)) continue;
      seen.add(name);
      const text = chunk(name);
      expect(text, name).toBeDefined();
      texts.push(text as string);
    }
  }
  expect(texts.length, 'the entry imports shared chunks').toBeGreaterThan(1);
  return decode(texts.join('\n'));
}

/** The console's entry, bundled the way a product's console bundles it (esbuild, code splitting). */
async function consoleBundle(cli: string) {
  const { build } = await import('esbuild');
  const outdir = join(cli, 'console');
  const result = await build({
    stdin: {
      contents: "export * from '@buffcore/admin-shell';",
      resolveDir: runningCli(),
      loader: 'js',
    },
    bundle: true,
    write: false,
    splitting: true,
    outdir,
    entryNames: 'index',
    format: 'esm',
    platform: 'browser',
    minify: true,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  });
  const files = new Map(result.outputFiles.map((f) => [relative(outdir, f.path), f.text]));
  return { entry: files.get('index.js') as string, chunk: (name: string) => files.get(name) };
}

/** What a start bundle holds of other languages, with the allowed strings taken out first. */
function otherLanguages(start: string, found: Awaited<ReturnType<typeof catalogs>>) {
  let rest = start;
  for (const text of found.allowed) rest = rest.split(text).join('');
  const literal = (text: string) => ['"', "'", '`'].some((q) => rest.includes(q + text + q));
  const zod = zodLocales();
  return {
    strings: found.telling.filter(([text]) => literal(text)).map(([t, file]) => `${file}: ${t}`),
    letters: (rest.match(otherScript) ?? []).filter((run) => !zod.includes(run)),
  };
}

describe("the studio page's language chunks", () => {
  let main = '';
  const cli = mkdtempSync(join(tmpdir(), 'buffcore-chunks-'));
  // One bundle for the whole file (the studio is large): the published CLI's build step, which
  // also keeps that bundle's chunks in memory for `pageChunk`.
  beforeAll(async () => {
    await writeBuiltPage(cli, runningCli());
    main = readFileSync(builtPage(cli), 'utf8');
  }, 120_000);
  afterAll(() => rmSync(cli, { recursive: true, force: true }));

  it('keeps every other language out of page.js and the chunks it imports at start', async () => {
    const chunks = new Map<string, string>();
    for (const name of readdirSync(join(cli, 'dist', 'ui', 'chunks'))) {
      chunks.set(name, (await pageChunk(name, cli)) as string);
    }
    const found = await catalogs();
    expect(found.telling.length).toBeGreaterThan(3000);
    expect(
      otherLanguages(
        atStart(main, (name) => chunks.get(name)),
        found,
      ),
    ).toEqual({
      strings: [],
      letters: [],
    });
    // The Spanish is there all the same, in the chunk loaded when someone picks it.
    expect(decode([...chunks.values()].join('\n'))).toContain('Servidor de desarrollo');
  }, 120_000);

  it("keeps every other language out of the console's entry and the chunks it imports", async () => {
    const { entry, chunk } = await consoleBundle(cli);
    expect(otherLanguages(atStart(entry, chunk), await catalogs())).toEqual({
      strings: [],
      letters: [],
    });
  }, 120_000);

  it('gives each new language its own chunk, loaded only when someone picks it', () => {
    for (const code of others) expect(main).toContain(`./chunks/${code}-`);
  });

  it('is served by a host through the workbench entry, as the page asks', async () => {
    const name = main.match(/chunks\/(es-[\w-]+\.js)/)?.[1] as string;
    expect(await served(name)).toBe(await pageChunk(name));
  });

  it('refuses a chunk name that is not a plain file name', async () => {
    expect(await pageChunk('../page.ts')).toBeUndefined();
    expect(await pageChunk('missing.js', cli)).toBeUndefined();
  });

  it('writes the page and its chunks for the published CLI, and reads them back', async () => {
    const chunks = join(cli, 'dist', 'ui', 'chunks');
    const written = readdirSync(chunks);
    expect(written.some((name) => name.startsWith('es-'))).toBe(true);
    expect(main).toContain('chunks/es-');
    const first = written[0] as string;
    expect(await pageChunk(first, cli)).toBe(readFileSync(join(chunks, first), 'utf8'));
    // A chunk this process did not bundle is read from the build's folder.
    writeFileSync(join(chunks, 'built-only.js'), 'export {};');
    expect(await pageChunk('built-only.js', cli)).toBe('export {};');
  });
});
