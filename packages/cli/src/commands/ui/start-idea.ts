// The host's idea for the start page: `.ape/start/idea.md` in the product (local, git-ignored
// state). Read bounded (at most 8,000 characters, cut at a character boundary), only through plain
// folders and a plain file (no link anywhere on the way); removed by `/started` once the brief has started.
import { closeSync, lstatSync, openSync, readSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { hasBrief } from './chat/planning-sources.ts';
import { ChatStore } from './chat/store.ts';

/** Where a host leaves the idea a person gave elsewhere: local state, never committed. */
export const START_IDEA_FILE = '.ape/start/idea.md';
const MAX_IDEA = 8000;
/** Enough bytes for MAX_IDEA characters of up to four bytes each. */
const MAX_BYTES = MAX_IDEA * 4;

/** The file's path when `.ape` and `start` are plain folders and `idea.md` a plain file. */
function ideaPath(root: string): string | undefined {
  const parts = START_IDEA_FILE.split('/');
  let at = root;
  for (const [index, part] of parts.entries()) {
    at = join(at, part);
    try {
      const stat = lstatSync(at);
      const last = index === parts.length - 1;
      if (stat.isSymbolicLink() || (last ? !stat.isFile() : !stat.isDirectory())) return undefined;
    } catch {
      return undefined;
    }
  }
  return at;
}

export function readIdea(root: string): string | undefined {
  const file = ideaPath(root);
  if (!file) return undefined;
  let fd: number | undefined;
  try {
    fd = openSync(file, 'r');
    const buffer = Buffer.alloc(MAX_BYTES);
    const read = readSync(fd, buffer, 0, MAX_BYTES, 0);
    // A character cut by the byte limit lies past the first MAX_IDEA characters, so it is dropped.
    const idea = Array.from(buffer.subarray(0, read).toString('utf8'))
      .slice(0, MAX_IDEA)
      .join('')
      .trim();
    return idea || undefined;
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** The brief has started: it has words, or a chat for it exists. The start page's work is done. */
export function briefStarted(root: string): boolean {
  if (hasBrief(root)) return true;
  try {
    return new ChatStore(root).all().some((chat) => chat.page === 'brief' && !chat.change);
  } catch {
    return false;
  }
}

/** Removes the idea, at that path only, once the brief has started: it is used once. */
export function forgetIdea(root: string): boolean {
  if (!briefStarted(root)) return false;
  const file = ideaPath(root);
  try {
    if (file) unlinkSync(file);
  } catch {
    // Already gone.
  }
  return true;
}
