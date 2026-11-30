// What the Save checks before it runs the product's hooks, for the folder `core.hooksPath` names
// in the product's checkout (git runs `<folder>/<hook name>`, `.exe` too on Windows):
//
// | In or around the hooks folder                                   | The Save           |
// |-----------------------------------------------------------------|--------------------|
// | hook-named file at its top, committed and the same bytes        | runs it            |
// | hook-named file at its top: changed, deleted, new or ignored    | stops, names it    |
// | any committed file in it (a helper a hook sources): changed or deleted | stops, names it |
// | a file that is neither (`.DS_Store`, husky 6-8's ignored `_/`)  | ignores it         |
// | `core.hooksPath` unset (`.git/hooks`) or inside `.git`           | not checked: limit |
// | a hooks folder outside the checkout                             | not checked: limit |
//
// "The same bytes" is a fresh hash of each file (`git hash-object`) against HEAD's blob, never
// git's stat cache, so a same-size edit with its time restored still stops the Save. `.git/hooks`
// is a limit, not a refusal: whoever can write it can write `.git/config` too, whose filters and
// merge drivers the Save's git runs anyway, and refusing it would stop every product whose hook
// tool installs there. Also not covered: a new, uncommitted helper a committed hook sources, what
// the hooks run from the working tree (scripts, Biome), and a write after this check.
import { lstatSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { shownFiles } from '../shown-files.ts';
import type { Git } from './save-git.ts';
import { locale, t } from './save-messages.ts';

/** The names git runs as hooks (githooks(5)). */
const HOOKS = new Set(
  `applypatch-msg pre-applypatch post-applypatch pre-commit pre-merge-commit prepare-commit-msg
  commit-msg post-commit pre-rebase post-checkout post-merge pre-push pre-receive update
  proc-receive post-receive post-update reference-transaction push-to-checkout pre-auto-gc
  post-rewrite sendemail-validate fsmonitor-watchman p4-changelist p4-prepare-changelist
  p4-post-changelist p4-pre-submit post-index-change`.split(/\s+/),
);
/** In any case: Windows and macOS open `PRE-COMMIT` for `pre-commit`. */
const hookNamed = (name: string) => HOOKS.has(name.toLowerCase().replace(/\.exe$/, ''));

/** The hooks folder from the checkout's top, when it is in the checkout and outside `.git`. */
async function hooksFolder(git: Git) {
  const path = (await git(['config', '--get', 'core.hooksPath']).catch(() => '')).trim();
  if (!path) return;
  const top = (await git(['rev-parse', '--show-toplevel'])).trim();
  const inside = relative(top, resolve(top, path)).replaceAll('\\', '/');
  if (inside.startsWith('..') || isAbsolute(inside) || /^\.git(?:\/|$)/i.test(inside)) return;
  return { top, folder: inside || '.' };
}

/** Each committed file under the folder at HEAD, by its path from the top: its blob id. */
async function committed(git: Git, top: string, folder: string) {
  const listed = await git(['-C', top, 'ls-tree', '-r', '-z', 'HEAD', '--', `${folder}/`]).catch(
    () => '',
  );
  const blobs = new Map<string, string>();
  for (const record of listed.split('\0').filter(Boolean)) {
    const tab = record.indexOf('\t');
    const [, type, id] = record.slice(0, tab).split(' ');
    if (type === 'blob' && id) blobs.set(record.slice(tab + 1), id);
  }
  return blobs;
}

/** The hook-named entries at the folder's top, as paths from the checkout's top. */
function hookFiles(top: string, folder: string): string[] {
  try {
    return readdirSync(join(top, folder))
      .filter(hookNamed)
      .map((name) => (folder === '.' ? name : `${folder}/${name}`));
  } catch {
    return [];
  }
}

/** The files the Save must not run as they are: changed, deleted, new or not a plain file. */
async function differing(git: Git, top: string, folder: string) {
  const blobs = await committed(git, top, folder);
  const candidates = [...new Set([...hookFiles(top, folder), ...blobs.keys()])].sort();
  const plain = candidates.filter((path) => {
    try {
      return lstatSync(join(top, path)).isFile() && blobs.has(path);
    } catch {
      return false;
    }
  });
  const hashes = plain.length
    ? (await git(['-C', top, 'hash-object', '--', ...plain])).trim().split(/\r?\n/)
    : [];
  const same = new Set(plain.filter((path, index) => hashes[index] === blobs.get(path)));
  return candidates.filter((path) => !same.has(path));
}

export async function editedHooks(git: Git, files: string[], fingerprint: string) {
  const hooks = await hooksFolder(git);
  if (!hooks) return;
  const found = await differing(git, hooks.top, hooks.folder).catch(() => [hooks.folder]);
  if (!found.length) return;
  const more = (count: number) => t('ui.save.hooksMore', { count });
  const detail = t('ui.save.hooksEdited', { files: shownFiles(found, locale(), more) });
  return {
    ok: false,
    detail,
    preview: files,
    fingerprint,
    refused: { file: undefined, reason: detail },
  };
}
