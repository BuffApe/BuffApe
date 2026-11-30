import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The nearest package.json owns the script, even when its modules have separate folders. */
export function packageFolder(dir: string): string {
  let at = dir;
  while (!existsSync(join(at, 'package.json')) && dirname(at) !== at) at = dirname(at);
  return at;
}
