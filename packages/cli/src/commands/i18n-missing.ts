import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CONSOLE_LANGUAGES,
  checkCatalogs,
  fileCode,
  type Messages,
  SOURCE_LOCALE,
  shownCode,
} from '@buffcore/i18n';
import { findRoot, loadComposition } from '../project.ts';
import { englishFiles, readLanguage } from './catalog-files.ts';

/**
 * `ape i18n missing`: for each language (the nine the console and studio speak, and the product's),
 * how many strings it lacks, which read in English until they are translated, and what is broken.
 * Writes nothing. Missing strings never fail it; a broken message (bad ICU, placeholders that
 * differ from English) or a glossary word lost in translation does.
 */

/** A language's fixed words: names and commands kept exactly as written (`keep`), and its terms. */
export interface Glossary {
  keep?: string[];
  terms?: Record<string, string>;
}

/** Where each language's glossary lives: `packages/i18n/glossary/<code>.json`. */
export const glossaryFile = (repo: string, code: string) =>
  join(repo, 'packages', 'i18n', 'glossary', `${code}.json`);

export interface LanguageGaps {
  locale: string;
  total: number;
  missing: string[];
  broken: string[];
}

async function readGlossary(repo: string, code: string): Promise<Glossary> {
  const file = glossaryFile(repo, code);
  return existsSync(file) ? (JSON.parse(await readFile(file, 'utf8')) as Glossary) : {};
}

/** A translation written as code beside the English (`prompt.es.ts`, exporting `es` or a default). */
async function codeFile(englishFile: string, locale: string): Promise<Messages> {
  const code = fileCode(locale);
  const file = englishFile.replace(/en\.ts$/, `${code}.ts`);
  if (file === englishFile || !existsSync(file)) return {};
  const loaded = await import(pathToFileURL(file).href);
  return (loaded.default ?? loaded[code] ?? {}) as Messages;
}

/** A kept word that the English uses and the translation dropped. */
const lostWords = (english: string, text: string, keep: readonly string[]) =>
  keep.filter((word) => english.includes(word) && !text.includes(word));

/**
 * Count each language's gaps over every English catalog file under `dirs`. English text is read
 * only for a file that has a translation to check, so an untranslated language costs no imports.
 */
export async function missingStrings(
  dirs: readonly string[],
  locales: readonly string[],
  repo: string,
): Promise<LanguageGaps[]> {
  const files = await englishFiles(dirs);
  const gaps: LanguageGaps[] = [];
  for (const locale of locales.filter((l) => fileCode(l) !== SOURCE_LOCALE)) {
    const row: LanguageGaps = { locale, total: 0, missing: [], broken: [] };
    const { keep = [] } = await readGlossary(repo, fileCode(locale));
    for (const [file, keys] of files) {
      row.total += keys.size;
      const translated = {
        ...(await readLanguage(file, locale)),
        ...(await codeFile(file, locale)),
      };
      for (const key of keys) if (!(key in translated)) row.missing.push(key);
      if (Object.keys(translated).length === 0) continue;
      const loaded = await import(pathToFileURL(file).href);
      const english = (loaded.default ?? loaded.en ?? {}) as Messages;
      for (const p of checkCatalogs(english, { [locale]: translated }))
        if (p.kind === 'invalid' || p.kind === 'placeholders')
          row.broken.push(`${p.key} (${p.kind})`);
      for (const [key, text] of Object.entries(translated)) {
        const lost = lostWords(english[key] ?? '', text, keep);
        if (lost.length) row.broken.push(`${key} (glossary: ${lost.join(', ')})`);
      }
    }
    gaps.push(row);
  }
  return gaps;
}

/** The lines `ape i18n missing` prints, and whether anything is broken. */
export function missingReport(gaps: readonly LanguageGaps[], list = false) {
  const lines: string[] = [];
  for (const row of gaps) {
    const name = shownCode(row.locale).padEnd(6);
    lines.push(
      `${name} ${row.missing.length} of ${row.total} missing (read in English)${row.broken.length ? `, ${row.broken.length} broken` : ''}`,
    );
    for (const key of row.broken) lines.push(`  broken   ${key}`);
    if (list) for (const key of row.missing) lines.push(`  missing  ${key}`);
  }
  return { lines, broken: gaps.reduce((n, row) => n + row.broken.length, 0) };
}

/** `ape i18n missing [--list]`: the product's folder and, in BuffCore's repository, its packages. */
export async function i18nMissing(options: { list?: boolean } = {}): Promise<void> {
  const root = findRoot();
  const repo = join(root, '..', '..');
  const composition = await loadComposition(root);
  const locales = [...new Set([...CONSOLE_LANGUAGES, ...composition.product.locales])];
  const gaps = await missingStrings([root, join(repo, 'packages')], locales, repo);
  const { lines, broken } = missingReport(gaps, options.list);
  for (const line of lines) console.log(line);
  process.exitCode = broken ? 1 : 0;
}
