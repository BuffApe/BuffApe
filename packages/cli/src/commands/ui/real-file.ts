// Read a file a route may show: open it first, then prove the open handle is the regular file, with
// one link, whose real path (links and junctions followed) stays inside every given folder, and read
// the bytes from that handle (as app-icon.ts does). A link or junction leading out, a hard link, a
// folder, a missing file or a path swapped while it was checked gives undefined.
import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { open, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';

type Identity = { dev: bigint; ino: bigint; nlink: bigint; isFile(): boolean };
export type InsideFile = { bytes: Buffer; real: string };

/** Linux names an open file's true path; elsewhere (Windows, macOS) Node has no such name. */
const FDS = '/proc/self/fd';
const byHandle = existsSync(FDS);

const within = (folder: string, file: string) => {
  const from = relative(folder, file);
  return !!from && !isAbsolute(from) && from !== '..' && !from.startsWith(`..${sep}`);
};
/** The handle is that path's file: same device and file id, a regular file with one link. */
const same = (handle: Identity, path: Identity) =>
  handle.isFile() && handle.nlink === 1n && handle.dev === path.dev && handle.ino === path.ino;

/**
 * The bytes of `file` and its real path, or undefined. `afterOpen` is for tests only: it runs
 * between the open and the checks, where a folder swap would happen.
 */
export async function readInside(
  file: string,
  folders: readonly string[],
  afterOpen?: () => void | Promise<void>,
): Promise<InsideFile | undefined> {
  const handle = await open(file, 'r').catch(() => undefined);
  if (!handle) return;
  try {
    const opened = await handle.stat({ bigint: true });
    await afterOpen?.();
    const real = await realpath(file);
    for (const folder of folders) if (!within(await realpath(folder), real)) return;
    const checked = await stat(real, { bigint: true });
    // The real path again: a swap during the checks changes it or the file id.
    if (!same(opened, checked) || (await realpath(file)) !== real) return;
    // Where the system names the open file itself, that name must be inside too: no race left.
    if (byHandle) {
      const held = await realpath(`${FDS}/${handle.fd}`);
      for (const folder of folders) if (!within(await realpath(folder), held)) return;
    }
    return { bytes: await handle.readFile(), real };
  } catch {
    return;
  } finally {
    await handle.close().catch(() => {});
  }
}

/** `readInside` for synchronous readers: the bytes, or undefined. */
export function readInsideSync(file: string, folders: readonly string[]): Buffer | undefined {
  let fd: number;
  try {
    fd = openSync(file, 'r');
  } catch {
    return;
  }
  try {
    const opened = fstatSync(fd, { bigint: true });
    const real = realpathSync.native(file);
    for (const folder of folders) if (!within(realpathSync.native(folder), real)) return;
    const checked = statSync(real, { bigint: true });
    if (!same(opened, checked) || realpathSync.native(file) !== real) return;
    if (byHandle) {
      const held = realpathSync.native(`${FDS}/${fd}`);
      for (const folder of folders) if (!within(realpathSync.native(folder), held)) return;
    }
    return readFileSync(fd);
  } catch {
    return;
  } finally {
    closeSync(fd);
  }
}
