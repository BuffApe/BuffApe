import { readdirSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import type { Platform } from '@buffcore/config';
import { createI18n, type IntlLoaders } from '@buffcore/i18n';
import { match } from '@formatjs/intl-localematcher';
import { findRoot, loadProduct, uiFolder } from '../project.ts';
import { installedAt } from './extension/surfaces.ts';
import { generatedFileMatches, writeGeneratedFile } from './generated-file.ts';
import { catalogFiles } from './i18n-catalogs.ts';
import { en } from './intl-locales.en.ts';
import { es } from './intl-locales.es.ts';
import { hasPhone } from './phone-peers.ts';
import { commandLocale } from './ui/commands.ts';

const translator = createI18n({ catalogs: [{ en, es }] });
export const intlLocalesText = (key: keyof typeof en, values?: Record<string, string>) =>
  translator.t(commandLocale(), key, values);

const formats = {
  DisplayNames: '@formatjs/intl-displaynames',
  ListFormat: '@formatjs/intl-listformat',
  PluralRules: '@formatjs/intl-pluralrules',
  RelativeTimeFormat: '@formatjs/intl-relativetimeformat',
} satisfies Record<keyof IntlLoaders, string>;

function dataFor(app: string, pkg: string, locales: readonly string[]): Set<string> {
  const dir = installedAt(pkg, app);
  if (!dir) throw new Error(intlLocalesText('intlLocales.missingPackage', { pkg }));
  const available = readdirSync(join(dir, 'locale-data'))
    .filter((file) => file.endsWith('.js'))
    .map((file) => file.slice(0, -3))
    .sort();
  const data = new Set<string>();
  for (const locale of locales) {
    const { baseName, language } = new Intl.Locale(locale);
    // Keep the same-language best fit (e.g. zh-TW → zh-Hant) and the base fallback if present.
    const candidates = available.filter((tag) => tag.split('-')[0] === language);
    const base = candidates.includes(language) ? language : '';
    const selected = match([baseName], candidates, base);
    if (!selected) throw new Error(intlLocalesText('intlLocales.noData', { locale, pkg }));
    data.add(selected);
    if (base) data.add(base);
  }
  return data;
}

/** As with extensions.gen.ts, the checked-in text matches the generator and Biome exactly. */
export function generatedIntlLoaders(
  app: string,
  locales: readonly string[],
  phone = true,
): string {
  // Web has the Intl data already: its file imports no locale data, so it needs no packages.
  if (!phone)
    return [
      '// Written by `ape i18n generate`: this product has no phone platform, so no Intl data. Never edit it.',
      "import type { IntlLoaders } from '@buffcore/i18n';",
      '',
      'export const intlLoaders: IntlLoaders = {};',
      '',
    ].join('\n');
  const lines = [
    '// Written by `ape i18n generate` from the locales in buffcore.config.ts: never edit it.',
    "import type { IntlLoaders } from '@buffcore/i18n';",
    '',
    'export const intlLoaders: IntlLoaders =',
    "  process.env.EXPO_OS === 'web'",
    '    ? {}',
    '    : {',
  ];
  for (const [format, pkg] of Object.entries(formats)) {
    const imports = [...dataFor(app, pkg, locales)].map(
      (locale) => `() => import('${pkg}/locale-data/${locale}.js')`,
    );
    const single = `        ${format}: [${imports.join(', ')}],`;
    if (single.length <= 100) lines.push(single);
    else
      lines.push(
        `        ${format}: [`,
        ...imports.map((load) => `          ${load},`),
        '        ],',
      );
  }
  return [...lines, '      };', ''].join('\n');
}

/**
 * The platforms say what the file holds: a product with neither ios nor android needs no Intl
 * data, so the check skips it and the generator writes the empty loaders, with no packages needed.
 * A product that lists no platforms (a bare config) counts as native.
 */
export async function intlLocaleFiles(
  root: string,
  locales: readonly string[],
  write = false,
  platforms?: readonly Platform[],
): Promise<string | undefined> {
  const app = uiFolder(root, 'app');
  if (!app) return;
  const phone = !platforms || hasPhone(platforms);
  if (!write && !phone) return;
  const file = join(app, 'src', 'i18n', 'intl-locales.gen.ts');
  const shown = relative(root, file).replaceAll('\\', '/');
  const text = generatedIntlLoaders(app, locales, phone);
  if (write) {
    await mkdir(dirname(file), { recursive: true });
    await writeGeneratedFile(file, text);
    console.log(
      intlLocalesText(phone ? 'intlLocales.wrote' : 'intlLocales.webOnly', { file: shown }),
    );
    if (!platforms) console.log(intlLocalesText('intlLocales.noPlatforms'));
  } else if (!(await generatedFileMatches(file, text)))
    return intlLocalesText('intlLocales.stale', { file: shown });
}

export async function generateIntlLocales(): Promise<void> {
  const root = findRoot();
  const { locales, platforms } = await loadProduct(root);
  await intlLocaleFiles(root, locales, true, platforms);
  await catalogFiles(root, locales, true);
}
