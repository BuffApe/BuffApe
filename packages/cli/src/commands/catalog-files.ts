import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { baseLanguage, fileCode } from '@buffcore/i18n';

/**
 * The catalog files `ape i18n pull` writes: a string goes into the JSON catalog for its language
 * that sits with the English file defining it (`locales/en.ts` → `locales/es.json`;
 * `core.en.ts` → `locales/es.json`).
 */

/**
 * English catalog files (`en.ts`, `<name>.en.ts`) under these folders, in order, with their keys;
 * `js` reads a published package's compiled ones (`en.js`) instead.
 */
export async function englishFiles(
  dirs: readonly string[],
  ext: 'ts' | 'js' = 'ts',
): Promise<Map<string, Set<string>>> {
  const files = new Map<string, Set<string>>();
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.name === `en.${ext}` || entry.name.endsWith(`.en.${ext}`)) {
        const text = await readFile(path, 'utf8');
        // A catalog's keys are quoted at the start of a line: `'notes.ready.title': …`.
        const keys = [...text.matchAll(/^\s*['"]([\w.-]+)['"]\s*:/gm)].map((m) => m[1] as string);
        if (keys.length) files.set(path, new Set(keys));
      }
    }
  };
  for (const dir of dirs) await walk(dir);
  return files;
}

/** The first English file that defines each key. */
export function fileOfKey(files: Map<string, Set<string>>): Map<string, string> {
  const owner = new Map<string, string>();
  for (const [file, keys] of files)
    for (const key of keys) if (!owner.has(key)) owner.set(key, file);
  return owner;
}

/**
 * English files translated beside the screens that load them: the approval words (contracts'
 * `workbench-approval.en.ts`) are translated as the studio's `approval.<code>.json`.
 */
const TRANSLATED_ELSEWHERE: Record<string, string> = {
  'workbench-approval': '../../../admin-shell/src/workbench/studio/i18n/approval',
};

/**
 * The JSON catalog for `locale` that goes with an English file: `<name>.<locale>.json` or
 * `<locale>.json` beside it, or `locales/<locale>.json` under its folder; a new one beside it
 * when none exists.
 */
export function localeFileFor(englishFile: string, locale: string): string {
  const dir = dirname(englishFile);
  const name = basename(englishFile).replace(/\.?en\.[jt]s$/, '');
  const elsewhere = TRANSLATED_ELSEWHERE[name] && join(dir, TRANSLATED_ELSEWHERE[name]);
  if (elsewhere && existsSync(dirname(elsewhere))) return `${elsewhere}.${locale}.json`;
  const candidates = [
    ...(name ? [join(dir, `${name}.${locale}.json`)] : []),
    join(dir, `${locale}.json`),
    join(dir, 'locales', `${locale}.json`),
  ];
  return candidates.find((file) => existsSync(file)) ?? join(dir, `${locale}.json`);
}

export async function readCatalog(file: string): Promise<Record<string, string>> {
  if (!existsSync(file)) return {};
  return JSON.parse(await readFile(file, 'utf8')) as Record<string, string>;
}

/**
 * What a language reads beside an English file, as the app reads it: the base file (`fr`), then a
 * regional file's differences (`fr-CA`). `zh-CN` and `pt-BR` are the `zh` and `pt` base files.
 */
export async function readLanguage(
  englishFile: string,
  locale: string,
): Promise<Record<string, string>> {
  const code = fileCode(locale);
  const base = baseLanguage(code);
  const regional = base === code ? {} : await readCatalog(localeFileFor(englishFile, code));
  return { ...(await readCatalog(localeFileFor(englishFile, base))), ...regional };
}

/**
 * Write a catalog as the repository keeps them: in the English file's order (`order`; keys it
 * lacks after), two spaces, a newline at the end.
 */
export async function writeCatalog(
  file: string,
  messages: Record<string, string>,
  order: Iterable<string> = [],
): Promise<void> {
  const first = [...order].filter((key) => key in messages);
  const keys = [...new Set([...first, ...Object.keys(messages)])];
  const sorted = Object.fromEntries(keys.map((key) => [key, messages[key]]));
  await writeFile(file, `${JSON.stringify(sorted, null, 2)}\n`, 'utf8');
}
