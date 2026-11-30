import { join, posix } from 'node:path';
import { registryFolders } from './milestone-lockfile.ts';
import { bare, type Packages } from './milestone-packages.ts';
import {
  type FileKind,
  fileKind,
  type Mode,
  references,
  type Why,
} from './milestone-references.ts';
import { type SourceTree, sourceTree } from './milestone-source-tree.ts';
import { isMetro, isSingleton, stockFiles, stockReferences } from './milestone-stock.ts';

/**
 * R2's import scan: every file a protected file reaches by a local reference, in the live
 * checkout or in a commit's tree. A small resolver on purpose: it reads only the file kinds it
 * understands (milestone-references.ts) and names, as `blocked`, every file of any other kind, with
 * a form it cannot follow, or with a reference it cannot resolve (a missing file, a package folder,
 * a symlink, a path out of the repository), with why. A symlink among the protected files or an
 * oversized input makes the inputs unavailable; nothing is ever presumed backend. Reaching a file
 * beyond the product, a workspace package linked into this repository, or an installed package
 * that is not a registry install, stops the scan there (it may import back into the product), so
 * every edit counts.
 */
export type Inputs = Readonly<{
  files: ReadonlySet<string>;
  /** The product reaches beyond itself or a linked workspace package: every edit counts. */
  beyond: boolean;
}>;
/** A file that blocks the scan, and why. */
export type BlockedFile = Readonly<{ file: string; why: Why }>;
/** Every file that blocks the scan, in the order the scan met them. */
export type Blocked = Readonly<{ blocked: readonly BlockedFile[] }>;

/** A scan that read more files than the limit: the inputs are unavailable, and the refusal says so. */
export type TooMany = Readonly<{ tooMany: true }>;
/** At most this many files are scanned; a larger input set is unavailable. */
export const MAX_FILES = 5_000;

/** How the caller classes a repository path: a protected root, beyond the product, or neither. */
export type PathRole = (path: string) => 'root' | 'beyond' | 'other';

/** What one tree's scan shares: its files, the stock toolchain files and resolved packages. */
type Scan = Readonly<{
  source: SourceTree;
  top: string;
  stock: ReadonlySet<string>;
  /** The folders of stock Metro configs, whose resolver sends the singletons there. */
  origins: readonly string[];
  packages: Packages;
}>;

/**
 * Inputs of `tree` (a commit, or the live checkout when undefined) of the product at `prefix`.
 * Installed packages are judged by the lockfiles of `approved`, the approved commit.
 */
export function protectedInputs(
  root: string,
  top: string,
  tree: string | undefined,
  role: PathRole,
  prefix: string,
  approved: string,
): Inputs | Blocked | TooMany | undefined {
  try {
    const source = sourceTree(root, top, tree);
    const start = source.paths.filter((path) => role(path) === 'root' && source.kind(path));
    if (start.some((path) => source.kind(path) === 'link')) return;
    const stock = stockFiles(source, prefix);
    const origins = [...stock].filter(isMetro).map((path) => posix.dirname(path));
    const locks = new Map<string, ReadonlyMap<string, string>>();
    const registry = (lock: string) => {
      if (!locks.has(lock)) locks.set(lock, registryFolders(root, approved, lock));
      return locks.get(lock) as ReadonlyMap<string, string>;
    };
    const packages = { found: new Map(), registry };
    return walk({ source, top, stock, origins, packages }, start, role);
  } catch {
    return;
  }
}

function walk(scan: Scan, start: string[], role: PathRole): Inputs | Blocked | TooMany {
  const { source, stock } = scan;
  const kindOf = (path: string): FileKind => (stock.has(path) ? 'code' : fileKind(path));
  const files = new Set(start);
  /** The kind each file is read as: its own, a tsconfig for `extends`, a leaf in a listing. */
  const planned = new Map(start.map((path) => [path, kindOf(path)]));
  let beyond = false;
  const blocked = new Map<string, Why>();
  let wave = start;
  let scanned = 0;
  while (wave.length) {
    scanned += wave.length;
    if (scanned > MAX_FILES) return { tooMany: true };
    for (const path of wave) if (planned.get(path) === 'blocked') blocked.set(path, 'unread');
    const readable = wave.filter((path) => !/^(?:leaf|blocked)$/.test(planned.get(path) ?? ''));
    const texts = source.read(readable);
    const next = new Set<string>();
    for (const path of readable) {
      const text = texts.get(path) ?? '';
      const found = stock.has(path)
        ? stockReferences(path, text)
        : references(planned.get(path) as FileKind, text, path);
      if (typeof found === 'string') blocked.set(path, found);
      else
        for (const [mode, spec] of found) {
          const hit = resolve(scan, path, mode, spec);
          if (hit === undefined) blocked.set(path, blocked.get(path) ?? why(path, mode, spec));
          else if (typeof hit === 'string') beyond = true;
          else
            for (const file of hit.files) {
              const kind = hit.as ?? kindOf(file);
              const before = planned.get(file);
              // Read again only a listed file now reached as code, or a file `extends` now names.
              if (before === kind || (before && before !== 'leaf' && kind !== 'tsconfig')) continue;
              planned.set(file, kind);
              files.add(file);
              // Beyond the product every edit counts, so its files need no reading.
              if (role(file) === 'beyond') beyond = true;
              else next.add(file);
            }
        }
    }
    wave = [...next];
  }
  if (blocked.size)
    return { blocked: [...blocked].map(([file, reason]) => ({ file, why: reason })) };
  return { files, beyond };
}

/** Why a reference that resolves to nothing blocks: a path out of the repository, or unread. */
function why(path: string, mode: Mode, spec: string): Why {
  if ((mode === 'module' || mode === 'entry') && !/^\.{1,2}(\/|$)/.test(spec))
    return spec.startsWith('/') ? 'outside' : 'unread';
  const target = posix.join(posix.dirname(path), spec.replace(/[?#].*$/, ''));
  return inside(target) ? 'unread' : 'outside';
}

/** What a reference reaches, and as what kind its files are read when not their own. */
type Hit = Readonly<{ files: readonly string[]; as?: FileKind }>;

/** Files a reference reaches, a linked package folder (a string), or `undefined` when unknown. */
function resolve(scan: Scan, path: string, mode: Mode, spec: string): Hit | string | undefined {
  const { source, top, packages } = scan;
  if (mode === 'url' || mode === 'style' || mode === 'page' || mode === 'folder')
    return urlFiles(source, path, spec, mode);
  const relative = /^\.{1,2}(\/|$)/.test(spec);
  if (mode === 'tsconfig' && relative) {
    const target = posix.join(posix.dirname(path), spec);
    const files = [target, `${target}.json`].filter((file) => source.kind(file) === 'file');
    return inside(target) && files.length ? { files, as: 'tsconfig' } : undefined;
  }
  // A package entry may name its own file without `./`, or a package.
  const own =
    relative || mode === 'entry'
      ? moduleFiles(source, path, relative ? spec : `./${spec}`)
      : undefined;
  if (own || relative) return own && { files: own };
  if (spec.startsWith('/')) return;
  // A stock Metro config resolves a singleton from its own folder, whoever imports it: both count.
  const from = [posix.dirname(path), ...(isSingleton(spec) ? scan.origins : [])];
  const found = from.map((folder) => bare(spec, join(top, folder), top, packages));
  if (found.includes(undefined)) return;
  const linked = found.find((hit) => typeof hit === 'string');
  return linked ?? { files: found.flat() as string[] };
}

const EXTENSIONS = ['.ts', '.tsx', '.d.ts', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json'];
/** Metro's platform files and react-native-web's `.web` beside the plain one: all count. */
const PLATFORMS = ['', '.web', '.native', '.ios', '.android'];
const ENDINGS = PLATFORMS.flatMap((platform) => EXTENSIONS.map((end) => platform + end));
const inside = (path: string) => path !== '..' && !path.startsWith('../');

/** A relative import: every candidate a resolver could pick counts; a package folder is refused. */
function moduleFiles(source: SourceTree, path: string, spec: string): string[] | undefined {
  const target = posix.join(posix.dirname(path), spec.replace(/[?#].*$/, ''));
  if (!inside(target) || source.kind(`${target}/package.json`)) return;
  const stem = target.replace(/\.(?:[cm]?[jt]sx?|json)$/, '');
  const candidates = new Set([
    target,
    ...[target, stem, `${target}/index`].flatMap((base) => ENDINGS.map((end) => base + end)),
  ]);
  const kinds = [...candidates].map((file) => [file, source.kind(file)] as const);
  if (kinds.some(([, kind]) => kind === 'link')) return;
  const files = kinds.filter(([, kind]) => kind === 'file').map(([file]) => file);
  return files.length ? files : undefined;
}

const FOLDERS = new WeakMap<SourceTree, ReadonlySet<string>>();
/** Whether a tree holds a file below `prefix` (`''` is the root): its folders, listed once. */
function isFolder(source: SourceTree, prefix: string): boolean {
  if (!prefix) return true;
  let folders = FOLDERS.get(source);
  if (!folders) {
    folders = new Set<string>();
    for (const path of source.paths)
      for (let at = path.indexOf('/'); at >= 0; at = path.indexOf('/', at + 1))
        (folders as Set<string>).add(path.slice(0, at + 1));
    FOLDERS.set(source, folders);
  }
  return folders.has(prefix);
}

/**
 * A URL in a style, a page or `new URL(…, import.meta.url)`: a file, or every file of a folder
 * (read as bytes, so as leaves). A literal relative `new URL` that names nothing in this tree
 * reads nothing from it (the other tree compared still sees the file if it appears); a style or
 * page reference must resolve.
 */
function urlFiles(
  source: SourceTree,
  path: string,
  spec: string,
  mode: 'url' | 'style' | 'page' | 'folder',
): Hit | undefined {
  // A `file:` URL names a path on the machine that the tree may not hold: it blocks.
  if (/^file:/i.test(spec)) return;
  if (!spec || /^(?:[a-z][\w+.-]*:|#|\/\/)/i.test(spec)) return { files: [] };
  const clean = spec.replace(/[?#].*$/, '');
  const folder = posix.dirname(path);
  const absolute = clean.startsWith('/');
  const targets = absolute
    ? mode === 'page'
      ? [posix.join(folder, clean), posix.join(folder, 'public', clean)]
      : []
    : [posix.join(folder, clean)];
  for (const target of targets) {
    if (!inside(target)) return;
    const kind = source.kind(target);
    if (kind === 'link') return;
    if (kind === 'file') return { files: [target] };
    const prefix = target === '.' ? '' : `${target.replace(/\/$/, '')}/`;
    const files = isFolder(source, prefix)
      ? source.paths.filter((file) => file.startsWith(prefix))
      : [];
    if (files.some((file) => source.kind(file) === 'link')) return;
    // A bundler's folder is read file by file; a URL's files are bytes.
    if (files.length) return mode === 'folder' ? { files } : { files, as: 'leaf' };
  }
  return (mode === 'url' || mode === 'folder') && !absolute ? { files: [] } : undefined;
}
