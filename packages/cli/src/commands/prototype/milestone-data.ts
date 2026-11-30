import { withoutComments } from './milestone-manifests.ts';
import type { Reference } from './milestone-references.ts';

/** A data file naming more paths than this is unreadable: each one is looked up in the tree. */
const MAX_PATHS = 1_000;
/** A URL, `#` anchor or `//host`: not a path in the repository. */
const REMOTE = /^(?:[a-z][\w+.-]*:|#|\/\/)/i;
/** A path as data writes it: no space, control character or backslash, and not only numbers. */
const PLAIN = /^[^\s\\]{1,400}$/;
const NUMBERS = /^[\d/.:-]+$/;

/** A string that names something relative: a folder separator or a file extension in it. */
const isPath = (value: string) =>
  PLAIN.test(value) &&
  !NUMBERS.test(value) &&
  !value.startsWith('/') &&
  !REMOTE.test(value) &&
  /\/|\.\w{1,8}$/.test(value);

/**
 * A JSON data file (scene data, a list of assets): every string, key or value, that looks like a
 * relative path is followed, like a folder a bundler reads, from the file's own folder. One that
 * names a file or a folder in the tree makes it an input; one that names nothing there is only a
 * string; one that leaves the repository blocks. A file that is not JSON (comments and trailing
 * commas are allowed), or with more than `MAX_PATHS` such strings, is unreadable. A string that
 * starts with `/` names the machine, not the repository, and is not followed.
 */
export function dataReferences(text: string): Reference[] | undefined {
  let value: unknown;
  try {
    value = JSON.parse(withoutComments(text.replace(/^﻿/, '')));
  } catch {
    return;
  }
  const paths = new Set<string>();
  const stack: unknown[] = [value];
  while (stack.length) {
    const item = stack.pop();
    if (typeof item === 'string') {
      if (isPath(item)) paths.add(item);
    } else if (item && typeof item === 'object') {
      for (const [key, child] of Object.entries(item)) {
        if (!Array.isArray(item) && isPath(key)) paths.add(key);
        stack.push(child);
      }
    }
    if (paths.size > MAX_PATHS) return;
  }
  return [...paths].map((path) => ['folder', path]);
}
