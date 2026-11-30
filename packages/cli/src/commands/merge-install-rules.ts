import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parse } from 'yaml';
import { same } from './change-merge-clean.ts';
import {
  folderOf,
  json,
  mainsPackage,
  packageKey,
  packageName,
  plainBins,
  record,
} from './merge-install-packages.ts';
import { patchFiles, patchSafe } from './merge-install-patches.ts';
import {
  mainsFields,
  npmrcAllowed,
  plainSpelling,
  workspaceRefusal,
} from './merge-install-settings.ts';

/**
 * Why ape installs nothing: a path that leaves the checkout, a pnpm setting a merge may not carry,
 * a patch that is not main's or writes outside its package, no package.json beside the lockfile,
 * or a package that is neither main's registry package nor a folder inside with a plain package.json.
 */
export type InstallRefusal = 'link' | 'setting' | 'patch' | 'manifest' | 'package';
/** Refused, and for a package, the first one that refused (its name or folder, as the branch wrote it). */
export type PlanRefusal = { refused: InstallRefusal; package?: string };
/** What may be installed: the links to point at main's folder, and the patches to compare with main's. */
export interface Plan {
  relinks: Relink[];
  patches: string[];
}
/** A link main's lockfile has too, pointed at main's folder after the install. */
export interface Relink {
  at: string;
  target: string;
}
/** Main's side, at its commit: its folder for this lockfile, its lockfile and its package.json. */
export interface MainPnpm {
  dir?: string;
  lock?: string;
  manifest?: string;
}

const DEPENDENCIES = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
];
const PROTOCOL = /(link|file|portal):/gi;
/** A trailing peer suffix, `(name@version)`: no separator, so it cannot leave a folder. */
const PEERS = /(?:\((?:@[\w.-]+\/)?[\w.-]+@[\w.+-]+\))+$/;

class Refused extends Error {
  readonly why: InstallRefusal;
  readonly package: string | undefined;
  constructor(why: InstallRefusal, name?: string) {
    super(why);
    this.why = why;
    this.package = name;
  }
}
const refuse = (why: InstallRefusal, name?: string): never => {
  throw new Refused(why, name);
};
/** YAML as pnpm writes it: no anchors or aliases (which could merge keys another parser reads differently). */
const yaml = (text: string) => parse(text, { maxAliasCount: 0, merge: false });

/** Every key and string under `value`, with the key it sits under; a `deprecated` notice is prose. */
function strings(value: unknown, visit: (text: string, key: string) => void, key = ''): void {
  if (typeof value === 'string') visit(value, key);
  else if (Array.isArray(value)) for (const item of value) strings(item, visit, key);
  else if (value && typeof value === 'object')
    for (const [name, item] of Object.entries(value)) {
      visit(name, '');
      if (name !== 'deprecated') strings(item, visit, name);
    }
}

/** A package name: one folder (or `@scope/` and one), never `.`, `..` or a separator. */
const NAME = /^(?:@[\w~-][\w.~-]*\/)?[\w~-][\w.~-]*$/;
/**
 * pnpm makes a folder of each dependency name: it must be a name. A lockfile entry key is a name
 * and a version, with no `.` or `..` segment. (Commands are `plainBins`.)
 */
function names(value: unknown, entries = false): void {
  if (Array.isArray(value)) for (const item of value) names(item);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  for (const [key, item] of Object.entries(value)) {
    if (entries && (key.includes('\\') || key.split('/').some((part) => /^\.\.?$/.test(part))))
      refuse('link');
    if (DEPENDENCIES.includes(key) && item && typeof item === 'object')
      for (const name of Object.keys(item)) if (!NAME.test(name)) refuse('link');
    names(item, key === 'packages' || key === 'snapshots');
  }
}

const folder = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

function rules(top: string, dir: string, main: MainPnpm) {
  const real = realpathSync.native(top);
  /**
   * Inside the checkout by its words, and by its real path (no link on the way, as SP16 checks):
   * a path that does not exist yet is judged by the nearest folder above it that does.
   */
  const inside = (path: string) => {
    let rel = relative(top, path);
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return false;
    for (;;) {
      try {
        lstatSync(join(top, rel));
        return same(realpathSync.native(join(top, rel)), join(real, rel));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || !rel) return false;
        rel = relative(top, join(top, rel, '..'));
      }
    }
  };
  const read = (rel: string): string | undefined => {
    try {
      if (!lstatSync(join(dir, rel)).isFile()) return refuse('link');
    } catch (error) {
      if (error instanceof Refused) throw error;
      return undefined;
    }
    if (!inside(join(dir, rel))) refuse('link');
    return readFileSync(join(dir, rel), 'utf8');
  };
  /** A manifest pnpm could read instead of package.json, beside it or without it. */
  const others = (rel: string) =>
    ['package.json5', 'package.yaml'].some((name) => existsSync(join(dir, rel, name)));
  /** A folder pnpm reads as a package: a plain package.json (no other form) with plain commands. */
  const manifest = (rel: string, label: string) => {
    let text: string | undefined;
    try {
      text = read(join(rel, 'package.json'));
    } catch {
      refuse('package', label);
    }
    const parsed = text === undefined || others(rel) ? undefined : json(text);
    if (!parsed || !plainBins(parsed)) return refuse('package', label);
    names(parsed);
    return parsed;
  };
  const mainLinks = new Set<string>();
  if (main.dir && main.lock) {
    const mainDir = main.dir;
    const lock = record(yaml(main.lock));
    const add = (base: string) => (text: string) => {
      for (const match of text.matchAll(PROTOCOL))
        if (match[1]?.toLowerCase() === 'link')
          mainLinks.add(resolve(mainDir, base, text.slice((match.index ?? 0) + match[0].length)));
    };
    for (const [base, entry] of Object.entries(record(lock.importers))) strings(entry, add(base));
    strings({ ...lock, importers: undefined }, add(''));
  }
  const relinks: Relink[] = [];
  /** One `link:`, `file:` or `portal:` path (or a `directory`), from `bases` inside the folder. */
  const path = (kind: string, text: string, bases: string[], dep?: string) => {
    const word = kind === 'link' ? text : text.replace(PEERS, '');
    if (!plainSpelling(word) || /^[\\/]/.test(word)) refuse('link');
    for (const base of bases) {
      const at = resolve(dir, base, word);
      if (inside(at)) {
        // A folder is a package pnpm reads; a `file:` tarball is judged by its lockfile entry.
        if (kind !== 'file' || folder(at)) manifest(relative(dir, at), dep ?? word);
        continue;
      }
      const target = main.dir && resolve(main.dir, base, word);
      if (kind !== 'link' || !target || !mainLinks.has(target)) refuse('link');
      if (dep && target) relinks.push({ at: join(dir, base, 'node_modules', dep), target });
    }
  };
  const scan = (bases: string[]) => (text: string, key: string) => {
    if (key === 'directory') path('directory', text, ['']);
    for (const match of text.matchAll(PROTOCOL)) {
      const kind = match[1]?.toLowerCase() ?? '';
      const rest = text.slice((match.index ?? 0) + match[0].length);
      path(kind, rest, kind === 'link' ? bases.slice(0, 1) : bases);
    }
  };
  return { inside, read, others, manifest, path, scan, relinks };
}
type Rules = ReturnType<typeof rules>;

/** Each patch a `patchedDependencies` map names, from `base`: a plain, safe file inside, kept in `patches`. */
function patched(dir: string, read: Rules['read'], patches: Set<string>) {
  return (base: string, value: unknown) => {
    for (const name of patchFiles(value)) {
      if (typeof name !== 'string' || !plainSpelling(name) || /^[\\/]/.test(name))
        return refuse('patch');
      const at = relative(dir, resolve(dir, base, name));
      let text: string | undefined;
      try {
        text = read(at);
      } catch {
        refuse('patch');
      }
      if (text === undefined || !patchSafe(text)) refuse('patch');
      patches.add(at.replaceAll('\\', '/'));
    }
  };
}

/**
 * pnpm's settings stay main's (see merge-install-settings.ts), and a package.json sits beside the
 * lockfile as a plain file, its only manifest: else pnpm takes the nearest one above the checkout.
 */
function settings({ read, scan, others }: Rules, main: MainPnpm) {
  if (!npmrcAllowed(read('.npmrc') ?? '')) refuse('setting');
  const workspace = record(yaml(read('pnpm-workspace.yaml') ?? '{}'));
  const why = workspaceRefusal(workspace);
  if (why) refuse(why);
  strings({ catalog: workspace.catalog, catalogs: workspace.catalogs }, scan(['']));
  let text: string | undefined;
  try {
    text = read('package.json');
  } catch {
    refuse('manifest');
  }
  if (text === undefined || others('.')) refuse('manifest');
  if (!mainsFields(json(text ?? '') ?? {}, json(main.manifest ?? '') ?? {})) refuse('setting');
}

/**
 * Each package the lockfile fetches is a registry package exactly as main's lockfile has it
 * (`mainsPackage`), or a folder inside the checkout read as a package (`folderOf`): a new
 * registry package, a tarball, a git or URL package is refused, by its name.
 */
function fetched(lock: Record<string, unknown>, main: MainPnpm, { path }: Rules) {
  const packages = record(lock.packages);
  const mains = record(record(main.lock ? yaml(main.lock) : {}).packages);
  return (key: string, label = packageName(key)) => {
    const local = Object.hasOwn(packages, key) ? folderOf(packages[key]) : undefined;
    if (local !== undefined) path('directory', local, [''], label);
    else if (!mainsPackage(key, packages, mains)) refuse('package', label);
  };
}

/**
 * Whether ape may install the merged commit's packages in `dir` (inside the checkout `top`), and
 * which links then point at main's folder. Refused: a `link:`, `file:` or `portal:` path, a
 * `directory`, a lockfile importer or a workspace pattern that leaves the checkout (by its words
 * or its real path), unless it is a `link:` main's lockfile has to the same place from main's
 * folder; a dependency name that is not a name; a folder pnpm reads as a package (each importer,
 * link and `file:` folder) without a plain package.json or with a command that is not a name; a
 * package `fetched` refuses; a patch file that is not plain, inside and safe (`patchSafe`; the
 * caller compares its bytes with main's); and the `settings` above.
 */
export function installPlan(top: string, dir: string, main: MainPnpm): PlanRefusal | Plan {
  try {
    const checks = rules(top, dir, main);
    const { inside, read, manifest, scan, path, relinks } = checks;
    const patches = new Set<string>();
    const patch = patched(dir, read, patches);
    settings(checks, main);
    const lock = record(yaml(read('pnpm-lock.yaml') ?? ''));
    names(lock);
    patch('', lock.patchedDependencies);
    const fetch = fetched(lock, main, checks);
    const importers = Object.entries(record(lock.importers));
    for (const [base, entry] of importers.length ? importers : [['.', lock] as const]) {
      if (!plainSpelling(base) || !inside(resolve(dir, base))) refuse('link');
      const deps = DEPENDENCIES.flatMap((field) => Object.entries(record(record(entry)[field])));
      const version = (dep: unknown) => record(dep).version;
      for (const [name, dep] of deps)
        if (String(version(dep)).startsWith('link:'))
          path('link', String(version(dep)).slice(5), [base], name);
      strings(base === '.' && !importers.length ? {} : entry, scan([base, '']));
      for (const [name, dep] of deps)
        if (typeof version(dep) !== 'string') refuse('package', name);
        else if (!String(version(dep)).startsWith('link:'))
          fetch(packageKey(name, String(version(dep))), name);
      const own = manifest(base, base === '.' ? 'package.json' : base);
      patch(base, record(own.pnpm).patchedDependencies);
      for (const field of [...DEPENDENCIES, 'pnpm']) strings(own[field] ?? {}, scan([base, '']));
    }
    strings({ ...lock, importers: undefined }, scan(['']));
    for (const key of Object.keys(record(lock.packages))) fetch(key);
    for (const key of Object.keys(record(lock.snapshots))) fetch(key.split('(')[0] ?? key);
    return { relinks, patches: [...patches] };
  } catch (error) {
    if (!(error instanceof Refused)) return { refused: 'setting' };
    return error.package === undefined
      ? { refused: error.why }
      : { refused: error.why, package: error.package };
  }
}
