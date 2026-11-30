import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** `0.6.0` or the tag's `v0.6.0`, as `0.6.0`; anything else is refused. */
export function parseVersion(text: string): string {
  const version = text.trim().replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(version))
    throw new Error(`"${text}" is not a release. Name one as x.y.z, e.g. 0.6.0.`);
  return version;
}

/**
 * Below zero when `a` is the older release. A prerelease (`0.6.0-stranger.…`, what a product made
 * from a test registry pins) comes just before its release.
 */
export function compareVersions(a: string, b: string): number {
  const split = (version: string) => {
    const [core = '', pre] = version.split(/-(.*)/s);
    return { parts: core.split('.').map(Number), pre };
  };
  const [va, vb] = [split(a), split(b)];
  for (let i = 0; i < 3; i++) {
    const difference = (va.parts[i] ?? 0) - (vb.parts[i] ?? 0);
    if (difference !== 0) return difference;
  }
  if (va.pre === vb.pre) return 0;
  if (va.pre === undefined) return 1;
  if (vb.pre === undefined) return -1;
  return va.pre < vb.pre ? -1 : 1;
}

// ─── The pin and the features, in buffcore.config.ts ──────────────────────────────────────────────

const PIN = /(\bbuffcore:\s*)(['"])(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\2/;

/** The release `buffcore.config.ts` pins. */
export function pinOf(config: string): string {
  const pin = config.match(PIN)?.[3];
  if (!pin) throw new Error(`No pin like buffcore: '0.4.0' in buffcore.config.ts.`);
  return pin;
}

export const bumpPin = (config: string, to: string) =>
  config.replace(PIN, (_all, key, quote) => `${key}${quote}${to}${quote}`);

/**
 * The features the config lists, read as `ape enable` writes them (`features: ['ai', …]`). Not
 * read by running the file: a feature the new release dropped would stop it loading mid-upgrade.
 * Null when the list is not written out.
 */
export function featuresOf(config: string): string[] | null {
  const list = config.match(/features:\s*\[([^\]]*)\]/)?.[1];
  if (list === undefined) return null;
  return [...list.matchAll(/['"]([^'"]+)['"]/g)].map((match) => match[1] ?? '');
}

// ─── The versions in package.json files ──────────────────────────────────────────────────────────

const BUFFCORE = /("@buffcore\/[a-z0-9-]+"\s*:\s*")([^"]*)(")/g;
const PROTOCOL = /^[a-z][a-z0-9+.-]*:/i;

/**
 * `text` with every `@buffcore/*` version set to `to`. A spec with a protocol (`link:` from
 * `ape link`, `workspace:`, `file:`) stays: that is how links survive an upgrade. `seen` lists
 * the versions it replaced. The rest of the file is left exactly as written.
 */
export function bumpRanges(text: string, to: string): { text: string; seen: string[] } {
  const seen: string[] = [];
  const next = text.replace(BUFFCORE, (whole, open: string, spec: string, close: string) => {
    if (PROTOCOL.test(spec)) return whole;
    const version = spec.match(/\d+\.\d+\.\d+/)?.[0];
    if (version) seen.push(version);
    return `${open}${to}${close}`;
  });
  return { text: next, seen };
}

// ─── Which package.json files ────────────────────────────────────────────────────────────────────

/** The patterns under `packages:` in pnpm-workspace.yaml (the ones that exclude are skipped). */
export async function workspacePatterns(root: string): Promise<string[]> {
  const file = join(root, 'pnpm-workspace.yaml');
  if (!existsSync(file)) return [];
  const patterns: string[] = [];
  let inPackages = false;
  for (const line of (await readFile(file, 'utf8')).split(/\r?\n/)) {
    if (/^packages:\s*$/.test(line)) {
      inPackages = true;
      continue;
    }
    if (/^[^\s#-]/.test(line)) {
      inPackages = false; // another top-level key
      continue;
    }
    const item = inPackages ? line.match(/^\s*-\s+(['"]?)([^'"#]+?)\1\s*(#.*)?$/) : null;
    if (item?.[2] && !item[2].startsWith('!')) patterns.push(item[2].replace(/^\.\//, ''));
  }
  return patterns;
}

/** The folders under `dir` that a workspace can hold: not node_modules, not dot folders (`.ape/wt`). */
async function folders(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((e) => e.isDirectory() && e.name !== 'node_modules' && !e.name.startsWith('.'))
    .map((e) => e.name);
}

/** The folders a pattern names: `*` is one folder, `**` any depth, a segment may mix `*` in. */
async function expand(base: string, segments: string[]): Promise<string[]> {
  const [head, ...rest] = segments;
  if (head === undefined) return [base];
  if (head === '**') {
    const deeper = await Promise.all(
      (await folders(base)).map((name) => expand(join(base, name), segments)),
    );
    return [...(await expand(base, rest)), ...deeper.flat()];
  }
  if (!head.includes('*')) return expand(join(base, head), rest);
  const name = new RegExp(`^${head.split('*').map(escapeRegExp).join('[^/]*')}$`);
  const matching = (await folders(base)).filter((entry) => name.test(entry));
  return (await Promise.all(matching.map((entry) => expand(join(base, entry), rest)))).flat();
}

const escapeRegExp = (text: string) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** The product's package.json files: the root's, and those of the workspace pnpm lists. */
export async function packageFiles(root: string): Promise<string[]> {
  const dirs = [root];
  for (const pattern of await workspacePatterns(root))
    dirs.push(...(await expand(root, pattern.split('/').filter(Boolean))));
  return [...new Set(dirs)].map((dir) => join(dir, 'package.json')).filter((f) => existsSync(f));
}

// ─── Writing, and putting it back ────────────────────────────────────────────────────────────────

/** One file's text before and after. */
export interface Edit {
  file: string;
  before: string;
  after: string;
}

/** The package.json files that change when the product moves to `to`, and the versions they held. */
export async function packageEdits(
  root: string,
  to: string,
): Promise<{ edits: Edit[]; seen: string[] }> {
  const edits: Edit[] = [];
  const seen: string[] = [];
  for (const file of await packageFiles(root)) {
    const before = await readFile(file, 'utf8');
    const bumped = bumpRanges(before, to);
    seen.push(...bumped.seen);
    if (bumped.text !== before) edits.push({ file, before, after: bumped.text });
  }
  return { edits, seen };
}

export const writeEdits = (edits: readonly Edit[]) =>
  Promise.all(edits.map((edit) => writeFile(edit.file, edit.after)));

export const undoEdits = (edits: readonly Edit[]) =>
  Promise.all(edits.map((edit) => writeFile(edit.file, edit.before)));
