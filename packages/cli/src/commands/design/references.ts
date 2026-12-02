// `design/references.md` keeps the reference study and the paths of its pictures; the pictures stay
// outside the repository, so a path can stop existing (another computer, a cleared folder).
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Tell } from './tells.ts';

const PICTURE =
  /`([^`\r\n]+?\.(?:png|jpe?g|webp|gif|avif))`|\]\(([^)\s]+?\.(?:png|jpe?g|webp|gif|avif))\)/gi;

/** Each picture `design/references.md` names (in backticks or as a link) that is not there. */
export async function missingReferences(root: string): Promise<Tell[]> {
  const file = join(root, 'design', 'references.md');
  if (!existsSync(file)) return [];
  const tells: Tell[] = [];
  for (const [index, line] of (await readFile(file, 'utf8')).split(/\r?\n/).entries())
    for (const [, quoted, linked] of line.matchAll(PICTURE)) {
      const path = quoted ?? linked ?? '';
      // A web address or a network share is never looked up: the check stays on this computer.
      if (/^(?:https?:\/\/|\\\\|\/\/)/i.test(path)) continue;
      const home = /^~[/]/.test(path);
      if (!existsSync(home ? join(homedir(), path.slice(2)) : resolve(root, path)))
        tells.push({ kind: 'reference', file: 'design/references.md', line: index + 1, path });
    }
  return tells;
}
