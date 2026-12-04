// Vite serves a file outside its root at `/@fs/` and the file's own path: `/@fs/home/me/x.ts` on
// Linux and macOS, `/@fs/C:/me/x.ts` on Windows. Both directions, as Vite itself reads them.
import { resolve } from 'node:path';

const PREFIX = '/@fs/';

/** The path Vite serves `file` at. */
export function viteFsPath(file: string) {
  return PREFIX + file.replaceAll('\\', '/').replace(/^\/+/, '');
}

/** The file a `/@fs/` path names, or undefined for any other path. */
export function viteFsFile(path: string) {
  if (!path.startsWith(PREFIX)) return undefined;
  const rest = path.slice(PREFIX.length).replace(/^\/+/, '');
  return resolve(/^[a-z]:\//i.test(rest) ? rest : `/${rest}`);
}
