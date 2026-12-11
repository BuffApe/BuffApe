/**
 * The studio's reads of main's committed authority files (the agents file with its level and
 * "Never ask", approvals, Codex's settings): through `readVerified`/`readVerifiedSync`
 * (turn-check-objects.ts), every object from the commit down checked against its id, in the
 * repository the folder is in (repo-of.ts), at main as an open ACP turn there noted it, or main by
 * name when none runs (`authorityRev`).
 * - Fast: a read is kept by (repository, commit id, path), which a verified read never changes.
 *   Main's commit by name comes from its ref file without running git, so a read of an unchanged
 *   main runs no git at all; a ref git keeps otherwise (reftable, a link) is listed by git.
 * - Throws, and the caller grants nothing: `GitBusy` while a turn has the repository's git settings
 *   changed, an object that does not match its id, a path that is not a file, no repository, and a
 *   repository whose check could not finish.
 */
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { checkHeld } from './git-safety.ts';
import { MAIN_REF } from './main-ref.ts';
import { type Checkout, checkoutOf } from './repo-of.ts';
import { hostGit, hostGitSync } from './safe-git.ts';
import { authorityRev } from './ui/chat/acp-hold.ts';
import { readVerified, readVerifiedSync } from './ui/chat/turn-check-objects.ts';

/** One read: the file's bytes (undefined: not on main) and the commit read (undefined: no main). */
export interface AuthorityFile {
  bytes: Buffer | undefined;
  commit: string | undefined;
}

const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const kept = new Map<string, Buffer | undefined>();
const KEEP = 512;

/** Main's commit from its ref file: null when main has none, undefined when git must list it. */
function mainFromFiles(gitDir: string): string | null | undefined {
  try {
    if (lstatSync(join(gitDir, 'reftable'), { throwIfNoEntry: false })) return undefined;
    const loose = join(gitDir, ...MAIN_REF.split('/'));
    const found = lstatSync(loose, { throwIfNoEntry: false });
    if (found) {
      const id = found.isFile() ? readFileSync(loose, 'utf8').trim() : '';
      return SHA.test(id) ? id : undefined;
    }
    const packed = join(gitDir, 'packed-refs');
    if (!lstatSync(packed, { throwIfNoEntry: false })) return null;
    for (const line of readFileSync(packed, 'utf8').split(/\r?\n/)) {
      const [id = '', name] = line.split(' ');
      if (name === MAIN_REF) return SHA.test(id) ? id : undefined;
    }
    return null;
  } catch {
    return undefined;
  }
}

/** `for-each-ref`'s exact line for main: its commit, or null when main has none. */
const LIST = ['for-each-ref', '--format=%(refname) %(objectname)', MAIN_REF];
const listed = (out: string) =>
  out
    .split(/\r?\n/)
    .find((line) => line.startsWith(`${MAIN_REF} `))
    ?.slice(MAIN_REF.length + 1)
    .trim() || null;

interface At {
  repo: Checkout;
  path: string;
  commit: string | null | undefined;
}

function at(root: string, file: string, rev: string | undefined): At {
  if (rev === undefined) throw new Error('authority_blocked');
  if (rev !== MAIN_REF && !SHA.test(rev)) throw new Error(`cannot read ${rev}`);
  checkHeld(root); // GitBusy while a turn has git's settings changed, or a `.git` leads elsewhere
  const repo = checkoutOf(root);
  if (!repo) throw new Error('no_repository');
  const prefix = relative(repo.top, realpathSync.native(root)).split(sep).join('/');
  if (prefix.startsWith('..') || isAbsolute(prefix)) throw new Error('no_repository');
  const path = prefix ? `${prefix}/${file}` : file;
  return { repo, path, commit: SHA.test(rev) ? rev : mainFromFiles(repo.gitDir) };
}

const keyOf = ({ repo, path }: At, commit: string) => `${repo.gitDir}\0${commit}\0${path}`;
function keep(key: string, bytes: Buffer | undefined) {
  if (kept.size >= KEEP) kept.delete(kept.keys().next().value as string);
  kept.set(key, bytes);
}

/**
 * `file` (from the product folder `root`, with `/`) on main as committed, verified; `rev` is the
 * revision to read (main's full ref name or a commit id), by default `authorityRev(root)`.
 */
export function readAuthoritySync(
  root: string,
  file: string,
  rev = authorityRev(root),
): AuthorityFile {
  const place = at(root, file, rev);
  const commit =
    place.commit === undefined
      ? listed(hostGitSync(place.repo.top, LIST, { timeout: 10_000 }))
      : place.commit;
  if (!commit) return { bytes: undefined, commit: undefined };
  const key = keyOf(place, commit);
  if (!kept.has(key)) keep(key, readVerifiedSync(place.repo, commit, place.path));
  return { bytes: kept.get(key), commit };
}

/** `readAuthoritySync`, without blocking the event loop. */
export async function readAuthority(
  root: string,
  file: string,
  rev = authorityRev(root),
): Promise<AuthorityFile> {
  const place = at(root, file, rev);
  const commit =
    place.commit === undefined
      ? listed(await hostGit(place.repo.top, LIST, { timeout: 10_000 }))
      : place.commit;
  if (!commit) return { bytes: undefined, commit: undefined };
  const key = keyOf(place, commit);
  if (!kept.has(key)) keep(key, await readVerified(place.repo, commit, place.path));
  return { bytes: kept.get(key), commit };
}
