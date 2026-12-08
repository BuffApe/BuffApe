import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileCode, SOURCE_LOCALE } from '@buffcore/i18n';
import { generatedFileMatches, writeGeneratedFile } from './generated-file.ts';
import { screenSurfaces } from './i18n-screens.ts';
import { intlLocalesText } from './intl-locales.ts';

/**
 * `catalogs.gen.ts` in each screen surface's `src/i18n`: one export per English file there
 * (`messages` for `en.ts`, `<area>` for `<area>.en.ts`), holding the English and the JSON of each
 * other language the product offers. The screens import it, so adding a language changes no code.
 */

const GENERATED = 'catalogs.gen.ts';

/** `activity` from `activity.en.ts`, `''` from `en.ts`. */
const areaOf = (file: string) => file.replace(/\.?en\.ts$/, '');

const camel = (words: string[]) =>
  words
    .filter(Boolean)
    .map((w, i) =>
      i ? w.charAt(0).toUpperCase() + w.slice(1) : w.charAt(0).toLowerCase() + w.slice(1),
    )
    .join('');

const identifier = (area: string, code: string) =>
  camel([...area.split(/[^a-zA-Z0-9]+/), ...code.split(/[^a-zA-Z0-9]+/)]);

const key = (code: string) => (/^[a-zA-Z_$][\w$]*$/.test(code) ? code : `'${code}'`);

/** The English files in a surface's `src/i18n` folder, by name. */
export function englishCatalogs(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => name === 'en.ts' || name.endsWith('.en.ts'))
    .sort();
}

/** Whether any code under `src` (tests aside) imports `target`, its generated file: older products don't. */
export function importsCatalogs(src: string, target: string): boolean {
  const walk = (dir: string): boolean =>
    readdirSync(dir, { withFileTypes: true }).some((entry) => {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) return false;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return walk(path);
      return (
        /\.tsx?$/.test(entry.name) &&
        !/\.test\.tsx?$/.test(entry.name) &&
        [...readFileSync(path, 'utf8').matchAll(/from '([^']*catalogs\.gen\.ts)'/g)].some(
          ([, spec]) => resolve(dirname(path), spec ?? '') === target,
        )
      );
    });
  return existsSync(src) && walk(src);
}

/** The JSON file of one area in one language: `es.json`, `activity.es.json`. */
export const languageFile = (area: string, locale: string) =>
  `${area ? `${area}.` : ''}${fileCode(locale)}.json`;

/** The text of a surface's `catalogs.gen.ts` (as Biome formats it). */
export function generatedCatalogs(folder: string, locales: readonly string[]): string {
  const others = [...new Set(locales.filter((l) => fileCode(l) !== SOURCE_LOCALE))];
  const imports: [string, string][] = [];
  const exports: string[] = [];
  for (const english of englishCatalogs(folder)) {
    const area = areaOf(english);
    const entries: string[] = [];
    for (const locale of [SOURCE_LOCALE, ...others]) {
      const name = identifier(area, locale);
      const file = locale === SOURCE_LOCALE ? english : languageFile(area, locale);
      const json = file.endsWith('.json') ? " with { type: 'json' }" : '';
      imports.push([`./${file}`, `import ${name} from './${file}'${json};`]);
      entries.push(key(locale) === name ? name : `${key(locale)}: ${name}`);
    }
    const exported = area ? camel(area.split(/[^a-zA-Z0-9]+/)) : 'messages';
    const single = `export const ${exported} = { ${entries.join(', ')} };`;
    exports.push(
      single.length <= 100
        ? single
        : [`export const ${exported} = {`, ...entries.map((e) => `  ${e},`), '};'].join('\n'),
    );
  }
  imports.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return [
    '// Written by `ape i18n generate` from the locales in buffcore.config.ts: never edit it.',
    ...imports.map(([, line]) => line),
    '',
    ...exports.flatMap((e) => [e, '']),
  ].join('\n');
}

/**
 * Write (or, with `write` false, check) each surface's `catalogs.gen.ts`, creating an empty JSON
 * file for a language an English file lacks. Returns what is stale, when checking; a surface
 * without the file (made before it existed) is left alone, so `ape upgrade` changes nothing.
 */
export async function catalogFiles(
  root: string,
  locales: readonly string[],
  write = false,
): Promise<string | undefined> {
  const stale: string[] = [];
  for (const { dir } of screenSurfaces(root)) {
    const folder = join(dir, 'src', 'i18n');
    const file = join(folder, GENERATED);
    const shown = relative(root, file).replaceAll('\\', '/');
    if (!write) {
      // A product made before the file existed imports its catalogs itself: nothing to check.
      if (
        existsSync(file) &&
        !(await generatedFileMatches(file, generatedCatalogs(folder, locales)))
      )
        stale.push(intlLocalesText('intlLocales.stale', { file: shown }));
      continue;
    }
    for (const english of englishCatalogs(folder))
      for (const locale of locales.filter((l) => fileCode(l) !== SOURCE_LOCALE)) {
        const json = join(folder, languageFile(areaOf(english), locale));
        if (!existsSync(json)) await writeFile(json, '{}\n');
      }
    await writeGeneratedFile(file, generatedCatalogs(folder, locales));
    console.log(intlLocalesText('intlLocales.wrote', { file: shown }));
    if (!importsCatalogs(join(dir, 'src'), file))
      console.log(
        intlLocalesText('intlLocales.unwired', {
          dir: relative(root, dir).replaceAll('\\', '/'),
          file: GENERATED,
        }),
      );
  }
  return stale.length ? stale.join('\n') : undefined;
}
