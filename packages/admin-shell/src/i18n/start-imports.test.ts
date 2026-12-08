// What the console and the studio load at start holds English alone: no file of another language
// is reachable from their entries through static imports, only through a loader's `import()`.
// Reads the source's import graph, so it holds for any bundler (the studio's built page is
// checked too, in the CLI's `ui-page-chunks.test.ts`).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { CONSOLE_LANGUAGES } from '@buffcore/i18n';
import { describe, expect, it } from 'vitest';

const packages = resolve(import.meta.dirname, '../../..');
const others = CONSOLE_LANGUAGES.filter((code) => code !== 'en').join('|');
/** A language's own file: `<code>.ts|json` or `<name>.<code>.ts|json` (`lang/es.ts`, `comp.es.ts`). */
const languageFile = new RegExp(`(^|[/\\\\.])(${others})\\.(ts|json)$`);
// BuffCore's own Spanish (errors, validation) is built into `createI18n` beside English, and the
// studio's chat reads a request someone sent in English or Spanish: those stay at hand.
// The contracts' approval words carry English and Spanish in one module for the terminal, so the
// studio reaches the Spanish file too (four strings; the CLI's `ui-page-chunks.test.ts` allows them).
const allowed = [
  /i18n[/\\]src[/\\]locales[/\\]es\.json$/,
  /questions\.es\.json$/,
  /contracts[/\\]src[/\\]modules[/\\]workbench-approval\.es\.ts$/,
];

/** Where `@buffcore/<name>[/sub]` points in this repository (its package's `exports`). */
function workspace(specifier: string): string | undefined {
  const [, name, sub] = specifier.match(/^@buffcore\/([\w-]+)(\/.+)?$/) ?? [];
  if (!name) return undefined;
  const manifest = join(packages, name, 'package.json');
  if (!existsSync(manifest)) return undefined;
  const exports = JSON.parse(readFileSync(manifest, 'utf8')).exports ?? {};
  const target = exports[`.${sub ?? ''}`];
  return typeof target === 'string' ? join(packages, name, target) : undefined;
}

/** The files `entry` reaches through static imports (`import type` and `import()` left out). */
function staticImports(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.tsx?$/.test(file)) continue;
    const source = readFileSync(file, 'utf8');
    const statements = source.matchAll(
      /^(?:import|export)(?!\s+type\b)(?:[^'";]*?\bfrom)?\s*['"]([^'"]+)['"]/gm,
    );
    for (const [, specifier = ''] of statements) {
      const target = specifier.startsWith('.')
        ? resolve(dirname(file), specifier)
        : workspace(specifier);
      if (target && existsSync(target)) queue.push(target);
    }
  }
  return seen;
}

describe('the files the console and the studio load at start', () => {
  const entries = {
    console: join(packages, 'admin-shell/src/index.ts'),
    studio: join(packages, 'admin-shell/src/workbench/index.ts'),
  };

  for (const [name, entry] of Object.entries(entries)) {
    it(`reach no other language's file from the ${name}'s entry`, () => {
      const files = [...staticImports(entry)];
      expect(files.length).toBeGreaterThan(50);
      const found = files.filter(
        (file) => languageFile.test(file) && !allowed.some((a) => a.test(file)),
      );
      expect(found).toEqual([]);
    });
  }

  it('knows every kind of language file by its name', () => {
    for (const name of [
      'lang/es.ts',
      'comp.es.ts',
      'structure.es.ts',
      'people.zh.json',
      'ja.json',
    ]) {
      expect(languageFile.test(name), name).toBe(true);
    }
    for (const name of ['comp.en.ts', 'english.ts', 'res.ts', 'lang/index.ts']) {
      expect(languageFile.test(name), name).toBe(false);
    }
  });

  it('finds a language file reached statically, as the catalogs for tests do', () => {
    const files = [...staticImports(join(packages, 'admin-shell/src/catalogs.ts'))];
    expect(files.some((file) => languageFile.test(file))).toBe(true);
    const core = [...staticImports(join(packages, 'i18n/src/core.ts'))];
    expect(core.some((file) => /locales[/\\]ja\.json$/.test(file))).toBe(true);
  });
});
