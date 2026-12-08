import { join } from 'node:path';
import { checkStrings, mergeCatalogs } from '@buffcore/i18n';
import { coreCatalog } from '@buffcore/i18n/core';
import type { Composition } from '@buffcore/server';
import { findRoot, loadComposition } from '../project.ts';
import { englishFiles } from './catalog-files.ts';
import { catalogFiles } from './i18n-catalogs.ts';
import { extensionReport } from './i18n-extensions.ts';
import { screenReport, usedKeys } from './i18n-screens.ts';
import { intlLocaleFiles } from './intl-locales.ts';

/** Every catalog the composition ships, merged per language as the app serves them. */
export function mergedCatalogs(composition: Composition) {
  return mergeCatalogs([
    coreCatalog,
    ...composition.modules.flatMap((m) => (m.catalog ? [m.catalog] : [])),
    ...(composition.catalogs ?? []),
  ]);
}

/**
 * `ape i18n check` for a composition: the lines it prints, and how many problems fail it (all
 * but unused keys). The counting is `checkStrings`, which Content › Translations calls too.
 */
export function checkReport(composition: Composition): { lines: string[]; blocking: number } {
  const { total, locales, problems } = checkStrings(
    mergedCatalogs(composition),
    composition.product.locales,
  );
  const lines = problems.map(
    (p) =>
      `${p.kind.padEnd(12)} ${p.locale.padEnd(6)} ${p.key}${p.detail ? `  (${p.detail})` : ''}`,
  );
  const blocking = problems.filter((p) => p.kind !== 'unused').length;
  lines.push(
    blocking
      ? `\n${blocking} problem(s) in ${locales.join(', ')}.`
      : `All ${total} strings are complete in ${locales.join(', ') || 'English'}.`,
  );
  return { lines, blocking };
}

/**
 * `ape i18n check`: missing keys, broken placeholders and stray keys per language the product
 * offers, in the screens' strings (`screenReport`), the extensions' (`extensionReport`) and then the
 * server's. Fails (exit 1) when a language the product offers is missing a key.
 * `ape i18n extract`: lists keys used in code that no catalog defines.
 */
export async function i18n(action: 'check' | 'extract', root = findRoot()): Promise<void> {
  const composition = await loadComposition(root);
  if (action === 'extract') {
    const dirs = [root, join(root, '..', '..', 'packages')];
    // The server's catalogs, and the console's and the app's (their English files, `en.ts`).
    const defined = new Set(Object.keys(mergedCatalogs(composition).en ?? {}));
    for (const keys of (await englishFiles(dirs)).values()) for (const k of keys) defined.add(k);
    const used = await usedKeys(dirs);
    const unknown = [...used].filter((k) => !defined.has(k) && k.includes('.'));
    console.log(`${used.size} keys used in code; ${defined.size} in the English catalogs.`);
    if (unknown.length) console.log(`Used but not defined:\n  ${unknown.join('\n  ')}`);
    process.exitCode = unknown.length ? 1 : 0;
    return;
  }
  process.exitCode = await checkAll(root, composition);
}

/** `ape i18n check` over a composition: prints its lines; 1 when anything blocks, else 0. */
export async function checkAll(root: string, composition: Composition): Promise<number> {
  const screens = await screenReport(root, composition.product.locales);
  const { extensions, locales, platforms } = composition.product;
  const stale = [
    await intlLocaleFiles(root, locales, false, platforms),
    await catalogFiles(root, locales),
  ].filter(Boolean);
  if (stale.length) console.error(stale.join('\n'));
  const added = await extensionReport(root, extensions, locales);
  const server = checkReport(composition);
  for (const line of [...screens.lines, ...added.lines, ...server.lines]) console.log(line);
  return stale.length || screens.blocking + added.blocking + server.blocking ? 1 : 0;
}
