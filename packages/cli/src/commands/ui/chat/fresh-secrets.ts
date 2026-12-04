// No secret leaves a fresh turn (S3d): a Codex turn can read every file its sandbox reads (it has no
// deny-read rule), and a diff could steer any agent into quoting one. Before an answer is kept,
// shown or passed on, it is compared with the values in the secret files such a turn can read: the
// files Claude's deny rules name (LINKED_SECRETS, SECRET_FOLDERS) in the turn's folder, in the main
// checkout when the folder is a linked worktree, and the home's secret folders (`.ssh`, `.aws`, …).
// An answer holding one is dropped. The values are read only to compare: never printed, stored or
// returned. Only the file's path is.
import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { LINKED_SECRETS } from './linked.ts';
import { SECRET_FOLDERS } from './secret-folders.ts';

/** Shorter values match ordinary words; they are not compared. */
const MIN_LENGTH = 8;
/** A larger file (a database or a dump) is not a list of values. */
const MAX_BYTES = 256 * 1024;
/** At most this many files from one place: a scan stays quick. */
const MAX_FILES = 400;

const PATTERNS = [
  ...LINKED_SECRETS.filter((pattern) => pattern !== '**/.git/**'),
  ...[...SECRET_FOLDERS].map((folder) => `**/${folder}/**`),
];

/** A key that names a secret: its plain words are compared too. */
const SECRET_KEY = /PASSWORD|SECRET|TOKEN|KEY|CREDENTIAL/i;
const LOOPBACK = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i;

/**
 * A value that is no secret: a short plain lowercase word (`development`) under a key that names
 * no secret, or a URL without user info on the loopback host, or with no query, no fragment and no
 * path beyond `/`.
 */
function ordinary(value: string, key: string): boolean {
  if (/^[a-z]+(?:[-_][a-z]+)*$/.test(value)) return value.length <= 12 && !SECRET_KEY.test(key);
  try {
    const url = new URL(value);
    if (!/^[a-z]+:$/.test(url.protocol) || url.username || url.password) return false;
    if (LOOPBACK.test(url.hostname)) return true;
    return !url.search && !url.hash && (url.pathname === '' || url.pathname === '/');
  } catch {
    return false;
  }
}

/** One value and the key it was found under (empty when none). */
interface Found {
  key: string;
  value: string;
}

/** Every string in a JSON document, with the nearest key above it. */
function jsonStrings(value: unknown, key = ''): Found[] {
  if (typeof value === 'string') return [{ key, value }];
  if (Array.isArray(value)) return value.flatMap((item) => jsonStrings(item, key));
  if (value && typeof value === 'object')
    return Object.entries(value).flatMap(([name, item]) => jsonStrings(item, name));
  return [];
}

/** One line's value: a `KEY=value`'s value (an unquoted one ends at ` #`), else the line. */
function lineValue(raw: string): Found[] {
  const line = raw.trim();
  if (!line || line.startsWith('#') || line.startsWith('-----')) return [];
  const assignment = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*[=:]\s*(.*)$/.exec(line);
  if (!assignment) {
    // A registry line in .npmrc (a path, then a name and `=`): the line, and what follows its last `=`.
    const tail = /=\s*([^=\s]+)\s*$/.exec(line)?.[1];
    return [{ key: '', value: line }, ...(tail ? [{ key: line, value: tail }] : [])];
  }
  const key = assignment[1] as string;
  const value = (assignment[2] as string).trim();
  const quoted = /^(['"])(.*?)\1/.exec(value);
  return [{ key, value: quoted ? (quoted[2] as string) : value.replace(/\s+#.*$/, '') }];
}

/** The values one secret file holds: a JSON file's strings, else each line's value. */
export function valuesOf(text: string, file = ''): string[] {
  let values: Found[];
  if (file.endsWith('.json')) {
    try {
      values = jsonStrings(JSON.parse(text));
    } catch {
      values = [];
    }
  } else values = text.split(/\r?\n/).flatMap(lineValue);
  return values
    .map(({ key, value }) => ({ key, value: value.trim() }))
    .filter(({ key, value }) => value.length >= MIN_LENGTH && !ordinary(value, key))
    .map(({ value }) => value);
}

/** The main checkout of a linked worktree the folder lies in, read from Git's own files. */
export function mainCheckout(folder: string): string | undefined {
  for (let dir = resolve(folder); ; dir = dirname(dir)) {
    const dotGit = join(dir, '.git');
    if (existsSync(dotGit)) {
      try {
        if (statSync(dotGit).isDirectory()) return;
        const gitdir = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, 'utf8'))?.[1]?.trim();
        if (!gitdir) return;
        const linked = resolve(dir, gitdir);
        const common = readFileSync(join(linked, 'commondir'), 'utf8').trim();
        return dirname(isAbsolute(common) ? common : resolve(linked, common));
      } catch {
        return;
      }
    }
    if (dirname(dir) === dir) return;
  }
}

/** The sign-in files a home keeps outside its secret folders. */
const HOME_FILES = [
  '.npmrc',
  '.git-credentials',
  '.netrc',
  '.config/gh/hosts.yml',
  '.pypirc',
  '.claude/.credentials.json',
];

const depth = (file: string) => file.split(/[/\\]/).length;

/** The secret files under one place, at most MAX_FILES, the shallowest first. */
function secretFiles(base: string, patterns: string[]): string[] {
  try {
    const files = globSync(patterns, {
      cwd: base,
      // Caches and saved commands are not where secrets are kept.
      exclude: (path) =>
        /(?:^|[/\\])(?:node_modules|\.git|cache|buildx|commands)$/.test(String(path)),
    });
    return [...new Set(files)]
      .filter((file) => !file.endsWith('.example'))
      .sort((a, b) => depth(a) - depth(b) || a.localeCompare(b))
      .slice(0, MAX_FILES)
      .map((file) => join(base, file));
  } catch {
    return [];
  }
}

/** How a file is named in a reason: from the folder, or `~/` for the home's. */
function nameOf(path: string, folder: string, home: string): string {
  const inHome = relative(home, path);
  const name =
    inHome.startsWith('..') || isAbsolute(inHome) ? relative(folder, path) : `~/${inHome}`;
  return name.replaceAll('\\', '/');
}

/** The secret file whose value the answer holds, or undefined. */
export function leakedSecret(folder: string, answer: string, home = homedir()): string | undefined {
  const main = mainCheckout(folder);
  const homeFolders = [...SECRET_FOLDERS].map((name) => join(home, name)).filter(existsSync);
  // Codex's sign-in lives in CODEX_HOME, which the turn can read.
  const codexHome = process.env.CODEX_HOME || join(home, '.codex');
  const files = [
    ...secretFiles(folder, PATTERNS),
    ...(main && resolve(main) !== resolve(folder) ? secretFiles(main, PATTERNS) : []),
    ...homeFolders.flatMap((dir) => secretFiles(dir, ['**/*'])),
    ...[...HOME_FILES.map((file) => join(home, file)), join(codexHome, 'auth.json')].filter(
      (file) => existsSync(file),
    ),
  ];
  for (const path of files) {
    try {
      const stat = statSync(path);
      if (!stat.isFile() || stat.size > MAX_BYTES) continue;
      const values = valuesOf(readFileSync(path, 'utf8'), path);
      if (values.some((value) => answer.includes(value))) return nameOf(path, folder, home);
    } catch {
      /* A file that cannot be read holds nothing to compare. */
    }
  }
}
