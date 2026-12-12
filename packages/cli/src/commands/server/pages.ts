// The page door's paths for `ape server setup` and `ape dev`: the patterns the product's packages
// declare (`pages`), checked as the API checks them at start and against the product's own admin
// screens, so Caddy and the development proxy send the API exactly what it answers.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CONSOLE_PAGE_PARTS, checkServed, pagePatterns } from '@buffcore/server';
import { loadComposition } from '../../project.ts';
import { repoRootOf } from '../inventory-files.ts';
import { adminScreens } from '../inventory-screens.ts';
import { surfaceDir } from '../prototype/export.ts';
import { CONSOLE_PART } from './caddyfile.ts';

/**
 * The declared page patterns (`/docs/*`, `/pricing`, and `/` and `/*` when a package answers the
 * root), none when the product has no composition;
 * pages declared as a function of the app are resolved with the product's settings.
 * Throws when one overlaps an admin screen the product adds (`createAdmin({ sections })`): the
 * console answers that path and everything under it.
 */
export async function declaredPages(root: string): Promise<string[]> {
  const entries = [join(root, 'src', 'app.ts'), join(root, 'apps', 'api', 'src', 'app.ts')];
  if (!entries.some((entry) => existsSync(entry))) return [];
  const { modules, product } = await loadComposition(root);
  const pages = pagePatterns(modules, { product });
  if (!pages.length) return [];
  const screens = await adminScreens(root, repoRootOf(root));
  for (const { path, file } of screens) {
    if (path !== '/') checkServed(pages, [path], `an admin screen in ${file}`, true);
  }
  return pages.map(({ path }) => path);
}

/**
 * The first parts the admin console answers at the product's address, for a product whose root a
 * package answers: BuffCore's (`CONSOLE_PAGE_PARTS`, `/app` among them) and the product's own
 * admin screens' (`/reports`) and the files of its public folder (`/logo.svg`, served at its root).
 * Caddy and the development server send these to the console, whatever their case, and the rest
 * to the API. A public file whose name can't go in a Caddy path is left out, with a warning: the
 * site answers it.
 */
export async function consoleParts(
  root: string,
  warn: (line: string) => void = console.warn,
): Promise<string[]> {
  const screens = await adminScreens(root, repoRootOf(root));
  const own = screens.map(({ path }) => path.toLowerCase().split('/')[1] ?? '');
  return [
    ...new Set([
      ...CONSOLE_PAGE_PARTS,
      ...own.filter((part) => part && !part.startsWith(':')),
      ...publicFiles(root).filter((name) => {
        if (CONSOLE_PART.test(name)) return true;
        warn(
          `The admin console's public file "${name}" is left out of the console's paths (only a-z, 0-9 and . _ ~ - go in one): the site answers it. Rename it to serve it from the console.`,
        );
        return false;
      }),
    ]),
  ];
}

/** The names in the admin console's public folder (`public/`), lowercased; none without one. */
function publicFiles(root: string): string[] {
  const admin = surfaceDir(root, 'admin');
  if (!admin || !existsSync(join(admin, 'public'))) return [];
  return readdirSync(join(admin, 'public')).map((name) => name.toLowerCase());
}

/**
 * Warnings for the console's public files that take a first part the site would use: a language's
 * prefix (`/es`) or a declared page's first part (`/docs`). The console answers them, not the site.
 */
export function publicClashes(
  root: string,
  pages: readonly string[],
  locales: readonly string[],
): string[] {
  const site = new Set([
    ...locales.map((locale) => locale.toLowerCase()),
    ...pages.map((path) => path.toLowerCase().split('/')[1] ?? '').filter(Boolean),
  ]);
  return publicFiles(root)
    .filter((name) => site.has(name))
    .map(
      (name) =>
        `The admin console's public file "${name}" takes /${name} from the site: the console answers it. Rename the file to give the path back.`,
    );
}
