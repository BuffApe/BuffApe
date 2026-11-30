import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ExtensionGrant } from '@buffcore/config';
import { checkStrings, type Messages } from '@buffcore/i18n';
import { englishFiles, localeFileFor, readCatalog } from './catalog-files.ts';

/**
 * The folder of an installed extension package: resolved from the product's API (where `ape add`
 * puts it), its console, its app, or the root (the playground). Null when none has it.
 */
function packageDir(root: string, name: string): string | null {
  for (const from of ['apps/api', 'apps/admin', 'apps/app', '.']) {
    try {
      let folder = dirname(createRequire(join(root, from, 'package.json')).resolve(name));
      while (!existsSync(join(folder, 'package.json'))) folder = dirname(folder);
      return folder;
    } catch {}
  }
  return null;
}

/**
 * `ape i18n check` for the extensions the product grants in `buffcore.config.ts`: the catalogs of
 * each one's console and app entries (`src/admin`, `src/app`; an installed package's compiled
 * `dist/admin`, `dist/app`) complete in each language the product offers, as the screens' are.
 * Their server strings are in the composition, checked with the server's. Each line names the
 * package; a granted package that isn't installed fails, since its strings can't be checked.
 */
export async function extensionReport(
  root: string,
  extensions: Readonly<Record<string, ExtensionGrant>> | undefined,
  locales: readonly string[],
): Promise<{ lines: string[]; blocking: number }> {
  const names = Object.values(extensions ?? {}).map((grant) => grant.package);
  if (names.length === 0) return { lines: [], blocking: 0 };
  const lines: string[] = [];
  let [blocking, total] = [0, 0];
  for (const name of names) {
    const dir = packageDir(root, name);
    if (!dir) {
      lines.push(`${'missing'.padEnd(12)} ${'-'.padEnd(6)} ${name}  (not installed: pnpm install)`);
      blocking += 1;
      continue;
    }
    const source = existsSync(join(dir, 'src'));
    const base = join(dir, source ? 'src' : 'dist');
    const files = await englishFiles(
      [join(base, 'admin'), join(base, 'app')],
      source ? 'ts' : 'js',
    );
    for (const file of files.keys()) {
      const catalog: Record<string, Messages> = {
        en: (await import(pathToFileURL(file).href)).default,
      };
      for (const locale of locales.filter((l) => l !== 'en'))
        catalog[locale] = await readCatalog(localeFileFor(file, locale));
      const found = checkStrings(catalog, locales);
      total += found.total;
      for (const p of found.problems) {
        if (p.kind !== 'unused') blocking += 1;
        lines.push(
          `${p.kind.padEnd(12)} ${p.locale.padEnd(6)} ${p.key}  (${name}${p.detail ? `: ${p.detail}` : ''})`,
        );
      }
    }
  }
  lines.push(
    blocking
      ? `${blocking} problem(s) in the extensions' strings (${names.join(', ')}).\n`
      : `The extensions' ${total} strings (${names.join(', ')}) are complete in ${locales.filter((l) => l !== 'en').join(', ') || 'English'}.`,
  );
  return { lines, blocking };
}
