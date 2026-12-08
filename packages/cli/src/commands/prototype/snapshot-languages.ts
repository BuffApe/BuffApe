// The floor's real languages beyond the first (LS1): a language is drawn in a floor run only for the
// scenes its changed catalog files reach. `en-XA`, `en-XC` and `ar-XB` stand in for it otherwise.

import { basename, resolve } from 'node:path';
import type { Scene } from '@buffcore/config';
import { hostGitBytes, localGitEnv } from '../safe-git.ts';

type GitList = (root: string, args: readonly string[]) => string;

const CATALOG = /^(?:.+\.)?([A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*)\.(?:json|[cm]?[jt]sx?)$/;

/** The language a catalog file holds (`ru.json`, `people.ru.json`, `lang/ru.ts`), among `languages`. */
export function catalogLanguage(file: string, languages: readonly string[]): string | undefined {
  const tag = CATALOG.exec(basename(file))?.[1]?.toLowerCase();
  return languages.find((language) => language.toLowerCase() === tag);
}

const gitList: GitList = (root, args) =>
  hostGitBytes(root, args, { timeout: 10_000, env: localGitEnv }).toString('utf8');

/**
 * The files changed since `base` (the last report's source commit), committed or not, untracked
 * ones included, as absolute paths; `undefined` when Git can't say.
 */
export function changedFiles(root: string, base: string, list = gitList): string[] | undefined {
  try {
    const names = [
      ...list(root, ['diff', '--name-only', '-z', '--no-renames', '--relative', base, '--']).split(
        '\0',
      ),
      ...list(root, ['ls-files', '-z', '--others', '--exclude-standard']).split('\0'),
    ];
    return [...new Set(names.filter(Boolean).map((name) => resolve(root, name)))];
  } catch {
    return;
  }
}

/**
 * By scene, the languages after the first to draw in the floor: each whose changed catalog files
 * the scene's known files hold. A scene whose files aren't known, or a file no scene's files hold
 * (one loaded later, or deleted), draws the language everywhere; so do all when `changed` is unknown.
 */
export function languagesByScene(
  scenes: readonly Pick<Scene, 'key'>[],
  languages: readonly string[],
  changed: readonly string[] | undefined,
  filesOf: (scene: string) => ReadonlySet<string> | undefined,
): Map<string, Set<string>> {
  const others = languages.slice(1);
  const catalogs = new Map<string, string[]>();
  for (const file of changed ?? []) {
    const language = catalogLanguage(file, others);
    if (language) catalogs.set(language, [...(catalogs.get(language) ?? []), file]);
  }
  const everywhere = (language: string) =>
    changed === undefined ||
    catalogs.get(language)?.some((file) => !scenes.some(({ key }) => filesOf(key)?.has(file)));
  const byScene = new Map<string, Set<string>>();
  for (const { key } of scenes) {
    const files = filesOf(key);
    const drawn = others.filter(
      (language) =>
        (changed === undefined || catalogs.has(language)) &&
        (!files || everywhere(language) || catalogs.get(language)?.some((file) => files.has(file))),
    );
    if (drawn.length) byScene.set(key, new Set(drawn));
  }
  return byScene;
}

/**
 * A floor run's languages after the first, by scene: where their catalog changed since `base`, the
 * last report's commit; with no checkout or last report to compare against, every language.
 */
export function floorLanguages(
  scenes: readonly Pick<Scene, 'key'>[],
  languages: readonly string[],
  root: string | undefined,
  base: string | undefined,
  inputs: { files?(scene: string): ReadonlySet<string> | undefined } | undefined,
) {
  const changed = root && base ? changedFiles(root, base) : undefined;
  return languagesByScene(scenes, languages, changed, (scene) => inputs?.files?.(scene));
}
