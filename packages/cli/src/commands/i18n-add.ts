import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createI18n, fileCode, SOURCE_LOCALE } from '@buffcore/i18n';
import type { Composition } from '@buffcore/server';
import { findRoot, loadComposition } from '../project.ts';
import { checkAll } from './i18n.ts';
import { en } from './i18n-add.en.ts';
import { es } from './i18n-add.es.ts';
import { catalogFiles } from './i18n-catalogs.ts';
import { i18nTranslate } from './i18n-translate.ts';
import { intlLocaleFiles } from './intl-locales.ts';
import { commandLocale } from './ui/commands.ts';

const translator = createI18n({ catalogs: [{ en, es }] });
export const addText = (key: keyof typeof en, values?: Record<string, string>) =>
  translator.t(commandLocale(), key, values);

const LOCALES = /(locales:\s*\[)([^\]]*)(\])/;

/** The config's text with `code` added at the end of its `locales` list, or undefined if none. */
export function withLocale(config: string, code: string): string | undefined {
  if (!LOCALES.test(config)) return;
  return config.replace(LOCALES, (_, open: string, list: string, close: string) => {
    const items = list.trim().replace(/,$/, '');
    return `${open}${items ? `${items}, ` : ''}'${code}'${close}`;
  });
}

/**
 * `ape i18n add <code>`: the one step that offers a language. Adds it to `locales` in
 * buffcore.config.ts, writes the screens' catalog files for it (empty until translated) and the
 * generated files that load them, drafts its strings with `ape i18n translate` when the product
 * has generation, and runs `ape i18n check`. Returns the check's exit code.
 */
export async function addLanguage(
  asked: string,
  root = findRoot(),
  loaded?: Composition,
): Promise<number> {
  let code: string;
  try {
    code = Intl.getCanonicalLocales(asked)[0] ?? '';
  } catch {
    code = '';
  }
  if (!code) {
    console.error(addText('i18nAdd.invalid', { code: asked }));
    return 1;
  }
  if (fileCode(code) === SOURCE_LOCALE) {
    console.error(addText('i18nAdd.english'));
    return 1;
  }
  const composition = loaded ?? (await loadComposition(root));
  const { product } = composition;
  if (product.locales.some((l) => fileCode(l) === fileCode(code))) {
    console.log(addText('i18nAdd.already', { code }));
    return 0;
  }
  const file = join(root, 'buffcore.config.ts');
  const changed = withLocale(await readFile(file, 'utf8'), code);
  if (!changed) {
    console.error(addText('i18nAdd.noLocales', { code }));
    return 1;
  }
  await writeFile(file, changed);
  console.log(addText('i18nAdd.added', { code }));
  const locales = [...product.locales, code];
  await intlLocaleFiles(root, locales, true, product.platforms);
  await catalogFiles(root, locales, true);
  if (product.features?.includes('generation')) await i18nTranslate(code);
  else console.log(addText('i18nAdd.write', { code }));
  return checkAll(root, { ...composition, product: { ...product, locales } });
}

export async function i18nAdd(code: string): Promise<void> {
  process.exitCode = await addLanguage(code);
}
