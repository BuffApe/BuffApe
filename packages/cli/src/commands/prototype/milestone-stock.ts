import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { codeReferences, type Reference, TOOLCHAIN, type Why } from './milestone-references.ts';
import type { SourceTree } from './milestone-source-tree.ts';
import stock from './milestone-stock.json' with { type: 'json' };

/**
 * R2's stock files: the bundler, test and transpiler configurations and the two scripts a product's
 * template wrote, recognised only by their exact bytes at the exact path the template wrote them
 * (milestone-stock.json, generated from the template and the releases' history by
 * `scripts/stock-toolchain.mjs`). Any other bytes or path stays a file the scan cannot follow.
 * Recognised, each is read as the code it is, and what it does to resolution is modelled here.
 */
export type StockEntry = Readonly<{
  path: string;
  sha256: string;
  /** Where the template held `{{key}}`: the offset in the template's text, and the key. */
  slots?: readonly (readonly [number, string])[];
}>;

/** The values the scaffolder accepts for each placeholder (create.ts); anything else is not stock. */
const VALUES: Readonly<Record<string, RegExp>> = {
  name: /[a-z][a-z0-9-]{1,38}/y,
  block: /[1-5]\d|6[0-4]/y,
};
const PLACEHOLDER = /\{\{(\w+)\}\}/g;

export const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/** A template file's entry: its hash and where its placeholders sit. */
export function stockEntry(path: string, template: string): StockEntry {
  const slots = [...template.matchAll(PLACEHOLDER)]
    .filter((match) => (match[1] as string) in VALUES)
    .map((match) => [match.index ?? 0, match[1] as string] as const);
  return { path, sha256: sha256(template), ...(slots.length ? { slots } : {}) };
}

/** The template text a product's file was filled from; `undefined` when a value breaks the rules. */
function unfilled(text: string, slots: StockEntry['slots'] = []): string | undefined {
  const values = new Map<string, string>();
  let out = '';
  let from = 0;
  let at = 0;
  for (const [offset, key] of slots) {
    const length = offset - at;
    out += `${text.slice(from, from + length)}{{${key}}}`;
    from += length;
    at = offset + key.length + 4;
    const pattern = VALUES[key] as RegExp;
    pattern.lastIndex = from;
    const value = pattern.exec(text)?.[0];
    if (value === undefined || (values.get(key) ?? value) !== value) return;
    values.set(key, value);
    from += value.length;
  }
  return out + text.slice(from);
}

const ENTRIES: readonly StockEntry[] = stock.files as StockEntry[];

/** Whether `text` at `path` (relative to the product root) is a stock toolchain file. */
export function isStock(path: string, text: string): boolean {
  return ENTRIES.some((entry) => {
    if (entry.path !== path) return false;
    const template = unfilled(text, entry.slots);
    return template !== undefined && sha256(template) === entry.sha256;
  });
}

/**
 * The stock Metro config's resolver sends these packages, and their subpaths, to the app's own
 * folder whoever imports them (every stock version holds this list; the generator refuses one
 * that does not).
 */
export const SINGLETONS = [
  'react',
  'react-dom',
  'react-native',
  'react-native-web',
  'react-native-unistyles',
  'react-native-svg',
];
export const isSingleton = (spec: string) =>
  SINGLETONS.some((name) => spec === name || spec.startsWith(`${name}/`));

export const isMetro = (path: string) => /(^|\/)metro\.config\.c?js$/.test(path);

/**
 * The template's scripts that read the disk when they run (the format hook and the first
 * install's lockfile step): stock by the same exact-bytes rule, at these paths only.
 */
export const SCRIPTS = ['.claude/hooks/format.mjs', 'scripts/bootstrap-lock.mjs'];
/** Whether a path relative to the product root can hold a stock file. */
export const stockPath = (path: string) => TOOLCHAIN.test(path) || SCRIPTS.includes(path);

/** The tree's stock files (repository paths) of the product at `prefix`. */
export function stockFiles(source: SourceTree, prefix: string): ReadonlySet<string> {
  const candidates = source.paths.filter(
    (path) =>
      path.startsWith(prefix) &&
      stockPath(path.slice(prefix.length)) &&
      source.kind(path) === 'file',
  );
  const texts = source.read(candidates);
  return new Set(
    candidates.filter((path) => isStock(path.slice(prefix.length), texts.get(path) ?? '')),
  );
}

/**
 * What a stock file reaches. Vite and Vitest configs are read as the plain code they are; Babel's
 * also loads its presets and plugins as packages. Metro's reads only Node's builtins and Expo's
 * defaults (its `fs` and `__dirname` reads name the app's own folder); Expo Router bundles every
 * module under the app's folder that no import names (its route folder, wherever the app's config
 * puts it, test files included), so all of that folder is an input. The two scripts are read for
 * their imports: what they read from the disk, or run, when they run is no module of the product.
 */
export function stockReferences(path: string, text: string): Reference[] | Why {
  if (isMetro(path))
    return [
      ['module', 'expo/metro-config'],
      ['folder', '.'],
    ];
  const script = SCRIPTS.some((name) => path === name || path.endsWith(`/${name}`));
  const found = codeReferences(text, false, script);
  if (typeof found === 'string' || !posix.basename(path).startsWith('babel.config.')) return found;
  return [...found, ['module', 'babel-preset-expo'], ['module', 'react-native-unistyles/plugin']];
}
