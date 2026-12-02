/**
 * Design turns may delete files inside `design/` and `prototype/` without asking: a single
 * delete command, alone, whose every path stays below one of those folders. The approval record
 * (`prototype/versions`) is never one of them, and neither is either folder as a whole.
 */
import { isAbsolute, relative, resolve } from 'node:path';
import { commandParts, partWords, programName } from './command-parts.ts';

const DELETES = new Set(['rm', 'del', 'erase', 'ri', 'remove-item', 'rmdir']);
const OPTION = /^-(?:[rRfv]+|-recursive|-force|recurse|force)$/i;
const GLOB = /[*?[\]]/;

function deletable(word: string, cwd: string): boolean {
  if (/[$`{}~%!]/.test(word)) return false;
  const path = relative(cwd, resolve(cwd, word));
  if (!path || isAbsolute(path)) return false;
  const parts = path.split(/[\\/]+/);
  const [top, second] = parts;
  if (parts.includes('..') || parts.length < 2 || !top || !second) return false;
  if (top !== 'design' && top !== 'prototype') return false;
  // The first two names are literal, so a pattern can never reach the approval record.
  if (GLOB.test(top) || GLOB.test(second)) return false;
  return !(top === 'prototype' && second.toLowerCase() === 'versions');
}

export function designDelete(command: string, cwd: string): boolean {
  const parts = commandParts(command);
  if (parts.length !== 1) return false;
  const [program, ...rest] = partWords(parts[0] as string);
  if (!program || !DELETES.has(programName(program)) || program !== program.trim()) return false;
  const paths = rest.filter((word) => !OPTION.test(word));
  if (rest.some((word) => word.startsWith('-') && !OPTION.test(word))) return false;
  return paths.length > 0 && paths.every((word) => deletable(word, cwd));
}
