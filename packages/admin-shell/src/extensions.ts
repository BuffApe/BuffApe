import { type Catalog, keyedLanguages, type LanguageLoaders } from '@buffcore/i18n';
import type { AdminSection } from './registry.ts';

/**
 * What a package's `./admin` entry gives the console (the kernel contract §4): its rail sections
 * and their strings, `export default defineAdminExtension({ key, sections, catalog })`. `ape add`
 * lists each installed one in the admin's `extensions.gen.ts`, which `createAdmin` takes as
 * `extensions`; the product's own options are one more contributor.
 */
export interface AdminExtension {
  /** The package's key: its section keys, screen paths (`/ext/<key>…`) and strings start with it. */
  key: string;
  sections?: readonly AdminSection[];
  catalog?: Catalog;
  /** Its strings in the other languages, each loaded when someone picks it (`i18n/lang/index.ts`). */
  languages?: LanguageLoaders;
}

export const defineAdminExtension = (extension: AdminExtension): AdminExtension => extension;

const startsWith = (key: string, name: string) =>
  name === key || name.startsWith(`${key}-`) || name.startsWith(`${key}_`);

function problemsOf(extension: AdminExtension, owners: Map<string, string>): string[] {
  const { key } = extension;
  const problems: string[] = [];
  for (const section of extension.sections ?? []) {
    const prior = owners.get(section.key);
    if (prior) problems.push(`section "${section.key}" is given by ${prior} too: rename one`);
    owners.set(section.key, `"${key}"`);
    if (!startsWith(key, section.key))
      problems.push(`section "${section.key}" must start with "${key}"`);
    for (const item of section.items) {
      if (item.path !== `/ext/${key}` && !item.path.startsWith(`/ext/${key}/`))
        problems.push(`screen ${item.path} must be under /ext/${key}`);
    }
  }
  const strings = Object.values(extension.catalog ?? {}).flatMap((m) => Object.keys(m));
  const stray = [...new Set(strings)].filter((name) => !name.startsWith(`${key}.`));
  if (stray.length)
    problems.push(`strings ${stray.slice(0, 3).join(', ')} must start with "${key}."`);
  return problems.map((problem) => `Admin extension "${key}": ${problem}.`);
}

/**
 * The rail's sections: the product's, then each extension's after them; and the extensions'
 * strings, and their languages loaded on demand. Throws, naming the extension, on a section another gives or a name without its key.
 */
export function withExtensions(
  product: readonly AdminSection[],
  extensions: readonly AdminExtension[],
): { sections: AdminSection[]; catalogs: Catalog[]; languages: LanguageLoaders[] } {
  const owners = new Map(product.map((s) => [s.key, 'the product']));
  const problems = extensions.flatMap((extension) => problemsOf(extension, owners));
  if (problems.length) throw new Error(problems.join('\n'));
  return {
    sections: [...product, ...extensions.flatMap((e) => e.sections ?? [])],
    catalogs: extensions.flatMap((e) => (e.catalog ? [e.catalog] : [])),
    languages: extensions.flatMap((e) => (e.languages ? [keyedLanguages(e.key, e.languages)] : [])),
  };
}

/**
 * The rail's order: ungrouped sections first, where they were; then the groups the product and
 * its extensions name, in the order first named; then BuffCore's. A section naming a group
 * already there joins its end, so a group's sections always come one after another.
 */
export function inRailOrder(
  added: readonly AdminSection[],
  core: readonly AdminSection[],
): AdminSection[] {
  const coreGroups = core.flatMap((s) => (s.group ? [s.group] : []));
  const ownGroups = added.flatMap((s) =>
    s.group && !coreGroups.includes(s.group) ? [s.group] : [],
  );
  const groups = [...new Set([...ownGroups, ...coreGroups])];
  const all = [...core, ...added];
  return [
    ...[...added, ...core].filter((s) => !s.group),
    ...groups.flatMap((g) => all.filter((s) => s.group === g)),
  ];
}
