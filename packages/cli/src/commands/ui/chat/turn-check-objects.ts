/**
 * The objects behind the guarded paths of every local branch. Git never checks an object's bytes
 * against its id when it reads one, so a loose object rewritten in place (the same id, new bytes)
 * changes what a commit holds with no ref moving. Each object is read raw and hashed:
 * `<type> <size>\0` and its bytes, with SHA-1 or SHA-256 by the id's length. Read only, with
 * `--no-replace-objects` (turn-check-run.ts).
 * - Before the turn, every local branch tip is walked (`walk`): the commit, every tree, and each
 *   guarded blob. A tree is read once by id, however many branches share it, and each level of
 *   every tip is one `cat-file` call, so many branches stay fast. After it, those very ids are
 *   hashed again (`forgedIn`), so a forged tree that drops a path cannot hide it; then the tips
 *   that are new since the note are walked, every tree on them hashed.
 * - `readVerified` reads one path at a ref the same way, for the studio's own reads of main.
 */
import { createHash } from 'node:crypto';
import { checkHeld } from '../../git-safety.ts';
import type { Guard } from './turn-check-paths.ts';
import { findGit, findGitSync, git, gitSync, type Repo } from './turn-check-run.ts';

/** Each object met, by id: the first ref that met it, and its paths there ('' at the top). */
export type Along = Map<string, { ref: string; paths: Set<string> }>;

const refPath = (ref: string, path: string) => (path ? `${ref}:${path}` : ref);

interface Raw {
  type: string;
  body: Buffer;
}

/** Reads `ids` raw; each is undefined when missing or when its bytes do not hash to its id. */
const readObjects = async (repo: Repo, ids: string[]) =>
  parsed(await git(repo, ['cat-file', '--batch'], ids.map((id) => `${id}\n`).join('')), ids);

/** `cat-file --batch`'s output for `ids`, each hashed against its id. */
function parsed(out: Buffer, ids: string[]): Map<string, Raw | undefined> {
  const found = new Map<string, Raw | undefined>();
  let at = 0;
  for (const id of ids) {
    const end = out.indexOf(0x0a, at);
    if (end < 0) throw new Error('git cat-file: short output');
    const [named, type = '', size] = out.subarray(at, end).toString('utf8').split(' ');
    const length = Number(size);
    if (named !== id || !type || !Number.isSafeInteger(length)) {
      found.set(id, undefined); // missing
      at = end + 1;
      continue;
    }
    const body = out.subarray(end + 1, end + 1 + length);
    const hash = createHash(id.length === 64 ? 'sha256' : 'sha1')
      .update(`${type} ${length}\0`)
      .update(body)
      .digest('hex');
    found.set(id, hash === id ? { type, body } : undefined);
    at = end + 2 + length;
  }
  return found;
}

interface Met {
  ref: string;
  path: string;
  id: string;
  type: string;
}

/**
 * Walks `tips` (a ref and its commit): the commit, every tree and each guarded blob (a link too),
 * each read raw and hashed. Returns what it met, and the `ref:path` of each object that is missing
 * or does not hash to its id (or is not the type its parent names).
 */
export async function walk(repo: Repo, tips: [string, string][], guard: Guard) {
  const met: Along = new Map();
  const forged = new Set<string>();
  const read = new Map<string, Raw | undefined>();
  const seen = new Set<string>();
  let level: Met[] = tips.map(([ref, id]) => ({ ref, path: '', id, type: 'commit' }));
  while (level.length) {
    const ids = [...new Set(level.map((item) => item.id))].filter((id) => !read.has(id));
    for (const [id, raw] of await readObjects(repo, ids)) read.set(id, raw);
    const next: Met[] = [];
    for (const { ref, path, id, type } of level) {
      if (seen.has(`${id} ${path}`)) continue;
      seen.add(`${id} ${path}`);
      const at = met.get(id) ?? { ref, paths: new Set<string>() };
      if (at.ref === ref) met.set(id, { ref, paths: at.paths.add(path) });
      const raw = read.get(id);
      if (raw?.type !== type) forged.add(refPath(ref, path));
      else if (type === 'commit') {
        const tree = /^tree ([0-9a-f]+)\n/.exec(raw.body.toString('utf8'))?.[1] ?? '';
        next.push({ ref, path, id: tree, type: 'tree' });
      } else if (type === 'tree')
        for (const [name, entry] of entries(raw.body, id.length / 2)) {
          const sub = path ? `${path}/${name}` : name;
          if (entry.mode === '40000') next.push({ ref, path: sub, id: entry.id, type: 'tree' });
          else if (entry.mode !== '160000' && guard.path(sub))
            next.push({ ref, path: sub, id: entry.id, type: 'blob' });
        }
    }
    level = next;
  }
  return { met, forged: [...forged].sort() };
}

/** The `ref:path` of each object in `met` that is now missing or does not hash to its id. */
export async function forgedIn(repo: Repo, met: Along): Promise<string[]> {
  const read = await readObjects(repo, [...met.keys()]);
  const found = [...met].filter(([id]) => !read.get(id));
  return found.flatMap(([, { ref, paths }]) => [...paths].map((path) => refPath(ref, path))).sort();
}

/** A tree's entries by exact name: mode and id. */
function entries(body: Buffer, size: number): Map<string, { mode: string; id: string }> {
  const found = new Map<string, { mode: string; id: string }>();
  for (let at = 0; at < body.length; ) {
    const space = body.indexOf(0x20, at);
    const end = body.indexOf(0, space);
    if (space < 0 || end < 0 || end + 1 + size > body.length) throw new Error('a broken tree');
    found.set(body.subarray(space + 1, end).toString('utf8'), {
      mode: body.subarray(at, space).toString('utf8'),
      id: body.subarray(end + 1, end + 1 + size).toString('hex'),
    });
    at = end + 1 + size;
  }
  return found;
}

/** What the studio's environment lends git for a read: where it is, and the temp folders. */
const SYSTEM = /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR)$/i;

/** A git call the read needs: its arguments and input. */
type Ask = { args: string[]; input?: string };

/**
 * The read's steps, shared by `readVerified` and `readVerifiedSync`: each git call is yielded and
 * its output sent back. Every object on the way is checked against its id and type.
 */
function* verifiedPath(ref: string, path: string): Generator<Ask, Buffer | undefined, Buffer> {
  const parts = path.split('/');
  function* object(id: string, type: string): Generator<Ask, Buffer, Buffer> {
    const raw = parsed(yield { args: ['cat-file', '--batch'], input: `${id}\n` }, [id]).get(id);
    if (raw?.type !== type) throw new Error(`${id} does not match its id`);
    return raw.body;
  }
  const commit = (yield { args: ['rev-parse', '--verify', '-q', ref] }).toString().trim();
  let id = /^tree ([0-9a-f]+)\n/.exec((yield* object(commit, 'commit')).toString())?.[1] ?? '';
  for (const [at, part] of parts.entries()) {
    const entry = entries(yield* object(id, 'tree'), id.length / 2).get(part);
    const last = at === parts.length - 1;
    if (!entry || (!last && entry.mode !== '40000')) return undefined;
    if (last && !/^100(644|755)$/.test(entry.mode)) throw new Error(`${ref}:${path}: not a file`);
    id = entry.id;
  }
  return yield* object(id, 'blob');
}

/** Where the read runs: refused for a bad name, held while a turn changed git's settings. */
function readAt(repo: { top: string; gitDir: string }, ref: string, path: string, exe: string) {
  if (ref.startsWith('-') || path.split('/').some((part) => ['', '.', '..'].includes(part)))
    throw new Error(`cannot read ${ref}:${path}`);
  checkHeld(repo.top); // not while an agent's turn has git's settings changed
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (pair): pair is [string, string] => SYSTEM.test(pair[0]) && pair[1] !== undefined,
    ),
  );
  return { tool: { exe, env }, cwd: repo.top, ...repo };
}

/**
 * Reads `path` (from the repository's top, with `/`) at `ref` in the repository fixed at studio
 * start, checking every object on the way against its id: the commit `ref` resolves to with
 * `rev-parse --verify`, each tree from the top down, and the blob. Git runs as for the check
 * (turn-check-run.ts, git-safety.ts), with only `PATH` and the temp folders from the studio's
 * environment. Returns the file's bytes, or undefined when nothing is at `path`; throws when an
 * object does not match its id, when `ref` is not a commit, or when `path` is a folder, a link or
 * a submodule, and `GitBusy` while an agent's turn has the repository's git settings changed.
 */
export async function readVerified(
  repo: { top: string; gitDir: string },
  ref: string,
  path: string,
): Promise<Buffer | undefined> {
  const pinned = readAt(repo, ref, path, await findGit([repo.top]));
  const steps = verifiedPath(ref, path);
  let step = steps.next();
  while (!step.done) step = steps.next(await git(pinned, step.value.args, step.value.input));
  return step.value;
}

/** `readVerified`, synchronously, for the studio's synchronous authority reads. */
export function readVerifiedSync(
  repo: { top: string; gitDir: string },
  ref: string,
  path: string,
): Buffer | undefined {
  const pinned = readAt(repo, ref, path, findGitSync([repo.top]));
  const steps = verifiedPath(ref, path);
  let step = steps.next();
  while (!step.done) step = steps.next(gitSync(pinned, step.value.args, step.value.input));
  return step.value;
}
