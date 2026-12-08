// Every catalog BuffCore ships (the core's, each module's, the shells', the extension packages',
// the command line's, the templates' and the playground's) has messages the runtime can read and
// format, in English, in Spanish and in each other language the console speaks: one check over
// every English file and the translations beside it (`.es.json`, `.es.ts`, `.<code>.json`, or
// written inline in a `createI18n` call), so a message that breaks `t()`
// or a pseudo-locale fails here and not only in whichever test renders it.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CONSOLE_LANGUAGES, checkCatalogs, type Messages } from '@buffcore/i18n';
import { describe, expect, it, vi } from 'vitest';
import { englishFiles, localeFileFor, readCatalog } from './commands/catalog-files.ts';
import { findRoot } from './project.ts';

/** The catalogs each file hands to `createI18n` when it loads (Spanish written inline). */
const inline = vi.hoisted(() => ({ file: '', found: [] as { file: string; catalog: unknown }[] }));
vi.mock('@buffcore/i18n', async (original) => {
  const real = await original<typeof import('@buffcore/i18n')>();
  return {
    ...real,
    createI18n: (options?: Parameters<typeof real.createI18n>[0]) => {
      for (const catalog of options?.catalogs ?? [])
        inline.found.push({ file: inline.file, catalog });
      return real.createI18n(options);
    },
  };
});

describe('every shipped catalog', () => {
  it('has messages the runtime can parse and format, in English and Spanish', async () => {
    const repo = join(findRoot(), '..', '..');
    const files = await englishFiles([
      join(repo, 'packages'),
      join(repo, 'apps', 'playground', 'src'),
      join(repo, 'apps', 'playground', 'admin'),
      join(repo, 'apps', 'playground', 'app'),
      join(repo, 'apps', 'playground', 'prototype'),
    ]);
    expect(files.size).toBeGreaterThan(140);
    const invalid: string[] = [];
    const report = (file: string, problems: ReturnType<typeof checkCatalogs>) => {
      for (const p of problems)
        if (p.kind === 'invalid') invalid.push(`${file}: ${p.locale} ${p.key}: ${p.detail}`);
    };
    for (const file of files.keys()) {
      inline.file = file;
      const loaded = await import(pathToFileURL(file).href);
      const english = (loaded.default ?? loaded.en) as Messages | undefined;
      if (!english) {
        invalid.push(`${file}: no default or \`en\` export`);
        continue;
      }
      const spanishTs = file.replace(/en\.ts$/, 'es.ts');
      const more = existsSync(spanishTs) ? await import(pathToFileURL(spanishTs).href) : {};
      const spanish = {
        ...(await readCatalog(localeFileFor(file, 'es'))),
        ...((more.default ?? more.es) as Messages | undefined),
      };
      report(file, checkCatalogs(english, { es: spanish }));
      // The other languages the console and studio speak: whatever files they have so far.
      for (const code of CONSOLE_LANGUAGES.filter((c) => c !== 'en' && c !== 'es')) {
        const translated = await readCatalog(localeFileFor(file, code));
        if (Object.keys(translated).length)
          report(file, checkCatalogs(english, { [code]: translated }));
      }
    }
    for (const { file, catalog } of inline.found) {
      const { en, es } = catalog as { en: Messages; es?: Messages };
      report(file, checkCatalogs(en, { es: es ?? {} }));
    }
    expect([...new Set(invalid)]).toEqual([]);
  }, 120_000);
});
