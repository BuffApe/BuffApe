import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { same } from '../change-merge-clean.ts';
import { plainPath } from './chat/store.ts';

/**
 * `<parent>/<name>` when it is itself: no link and no junction of any kind. `lstat` calls a
 * junction to a `\\?\Volume{...}` path an ordinary folder, so the real paths are compared too.
 * It may be absent; anything else throws.
 */
function own(parent: string, name: string): string {
  const path = plainPath(join(parent, name));
  const real = () => same(realpathSync.native(path), join(realpathSync.native(parent), name));
  if (existsSync(path) && !real()) throw new Error('linked');
  return path;
}

/** Makes the folder when it is absent, then asks again that it is itself. */
function folder(parent: string, name: string): string {
  const path = own(parent, name);
  if (!existsSync(path)) mkdirSync(path);
  return own(parent, name);
}

function ignoreFolder(folder: string): void {
  try {
    writeFileSync(join(folder, '.gitignore'), '*\n', { flag: 'wx' });
  } catch {
    /* It is there already. */
  }
}

/**
 * The one writer of ape's local logs, `<root>/.ape/logs/<name>`: a link anywhere on the way
 * (`.ape`, `.ape/logs` or the file) is never followed (see `own`). Without `text` the older log is
 * removed.
 * `text` is made only after the way is checked, and a failure (its own included) writes nothing.
 * `selfIgnored` makes the folder ignore itself, for a log written into a checkout that must stay
 * clean whether or not the product ignores `.ape`. It returns whether the file is there now.
 */
export function keepLog(
  root: string,
  path: string,
  text?: () => string,
  selfIgnored = false,
): boolean {
  try {
    const ape = own(root, '.ape');
    const logs = own(ape, 'logs');
    const file = own(logs, basename(path));
    if (!text) {
      rmSync(file, { force: true });
      return false;
    }
    const content = text();
    // Checked again as each part is made, so a link made in between is refused too.
    folder(folder(root, '.ape'), 'logs');
    if (selfIgnored) ignoreFolder(logs);
    writeFileSync(own(logs, basename(path)), content);
    return true;
  } catch {
    return false;
  }
}
