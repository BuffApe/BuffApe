import { createHash } from 'node:crypto';
import { closeSync, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';

/** The brand's app icon, in the product's working copy; Brand's Save owns it with the rest of `design/`. */
export const APP_ICON_PATH = 'design/app-icon.png';
export const APP_ICON_SIDE = 1024;
export const APP_ICON_MAX_BYTES = 1024 * 1024;

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

type Icon = { bytes: Buffer; fingerprint: string };
/** Git's racy-clean window: a file changed this recently can change again within one timestamp tick. */
const RACY_MS = 2000;
/** The last read of each product's icon, kept while the file's size, mtime and inode are the same. */
const seen = new Map<string, { key: string; at: number; icon: Icon | null }>();

/** The icon: only a regular file with one link, no link in its folders, and a valid PNG. */
function readIcon(root: string): Icon | null {
  let path = root;
  for (const part of APP_ICON_PATH.split('/')) {
    path = join(path, part);
    if (lstatSync(path).isSymbolicLink()) return null;
  }
  const fd = openSync(path, 'r');
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size === 0 || stat.size > APP_ICON_MAX_BYTES)
      return null;
    const key = `${stat.size}:${stat.mtimeMs}:${stat.ino}`;
    const known = seen.get(root);
    // Trusted only when the file was already old at that read: a same-size rewrite in the same tick keeps the same key.
    if (known?.key === key && known.at - stat.mtimeMs > RACY_MS) return known.icon;
    // One byte more than the file had shows a file that grew after the stat.
    const bytes = Buffer.allocUnsafe(stat.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const read = readSync(fd, bytes, length, bytes.length - length, null);
      if (read === 0) break;
      length += read;
    }
    if (length !== stat.size) return null;
    const whole = bytes.subarray(0, length);
    const icon = validateIcon(whole).ok
      ? { bytes: whole, fingerprint: createHash('sha256').update(whole).digest('hex') }
      : null;
    seen.set(root, { key, at: Date.now(), icon });
    return icon;
  } finally {
    closeSync(fd);
  }
}

/** The icon file, or null when it is missing, a link, empty, over 1 MB or not a 1024 PNG. */
export function readAppIcon(root: string): Icon | null {
  try {
    return readIcon(root);
  } catch {
    return null;
  }
}

export type IconCheck = { ok: true } | { ok: false; reason: 'not-png' | 'wrong-size' | 'too-big' };

/** A PNG of exactly 1024 by 1024 and at most 1 MB, read from its first bytes; no decoder. */
export function validateIcon(buffer: Buffer): IconCheck {
  const png =
    buffer.length >= 24 &&
    buffer.subarray(0, 8).equals(SIGNATURE) &&
    buffer.toString('latin1', 12, 16) === 'IHDR';
  if (!png) return { ok: false, reason: 'not-png' };
  if (buffer.readUInt32BE(16) !== APP_ICON_SIDE || buffer.readUInt32BE(20) !== APP_ICON_SIDE)
    return { ok: false, reason: 'wrong-size' };
  return buffer.length > APP_ICON_MAX_BYTES ? { ok: false, reason: 'too-big' } : { ok: true };
}

/** The studio state's fact about the icon: its size and fingerprint, never the bytes. */
export function appIconFact(root: string) {
  const icon = readAppIcon(root);
  return icon ? { bytes: icon.bytes.length, fingerprint: icon.fingerprint } : null;
}
