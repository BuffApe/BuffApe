import { closeSync, fstatSync, openSync, readSync } from 'node:fs';

export class FileTooLarge extends Error {}

/** Cap bytes actually read, including if the file grows between stat and read. */
export function boundedText(file: string, limit: number): string {
  const fd = openSync(file, 'r');
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Error('Expected a file');
    if (stat.size > limit) throw new FileTooLarge();
    const bytes = Buffer.allocUnsafe(stat.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const read = readSync(fd, bytes, length, bytes.length - length, null);
      if (read === 0) break;
      length += read;
    }
    if (length > stat.size) throw new FileTooLarge();
    return bytes.toString('utf8', 0, length);
  } finally {
    closeSync(fd);
  }
}
