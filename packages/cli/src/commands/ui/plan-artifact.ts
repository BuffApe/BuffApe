import { lstat, open } from 'node:fs/promises';
import { join } from 'node:path';

/** Parse the bounded text read from one regular, single-link handle matching the lstat entry. */
export async function artifact<T>(root: string, file: string, parse: (text: string) => T) {
  try {
    const folder = await lstat(join(root, 'plan'));
    const entry = await lstat(join(root, 'plan', file));
    if (
      !folder.isDirectory() ||
      folder.isSymbolicLink() ||
      !entry.isFile() ||
      entry.isSymbolicLink()
    )
      return null;
    const handle = await open(join(root, 'plan', file), 'r');
    try {
      const opened = await handle.stat();
      if (
        !opened.isFile() ||
        opened.nlink !== 1 ||
        opened.dev !== entry.dev ||
        opened.ino !== entry.ino ||
        opened.size > 64 * 1024
      )
        return null;
      const buffer = Buffer.alloc(64 * 1024);
      let length = 0;
      while (length < buffer.length) {
        const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
        if (!bytesRead) break;
        length += bytesRead;
      }
      if (length !== opened.size) return null;
      const text = buffer.toString('utf8', 0, length);
      // An unfinished comment makes facts unknown; parse exactly the text checked here.
      if (text.replace(/<!--[\s\S]*?-->/g, '').includes('<!--')) return null;
      return parse(text);
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}
