// A small, guarded reader of `.zip` files (also what a `.docx` is), with Node's own zlib: no new
// dependency. Every entry's count and unpacked size are checked against the caps before anything
// is unpacked, and each entry unpacks to at most the size its directory declares (a zip bomb that
// lies about its sizes stops there).
import { inflateRawSync } from 'node:zlib';

export interface ZipEntry {
  path: string;
  bytes: Buffer;
}
export interface ZipLimits {
  files: number;
  bytes: number;
}
export class ZipRefused extends Error {
  readonly reason: 'invalid' | 'files' | 'bytes' | 'path';
  readonly detail: string;
  constructor(reason: ZipRefused['reason'], detail = '') {
    super(reason);
    this.reason = reason;
    this.detail = detail;
  }
}

const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

function endRecord(zip: Buffer): number {
  // The end record is the last 22 bytes plus a comment of at most 65,535.
  for (let at = zip.length - 22; at >= Math.max(0, zip.length - 22 - 0xffff); at--)
    if (zip.readUInt32LE(at) === END) return at;
  throw new ZipRefused('invalid');
}

export interface ZipListed {
  path: string;
  method: number;
  packed: number;
  size: number;
  local: number;
}

function listEntries(zip: Buffer): ZipListed[] {
  const end = endRecord(zip);
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const entries: ZipListed[] = [];
  for (let index = 0; index < count; index++) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== CENTRAL) throw new ZipRefused('invalid');
    const nameLength = zip.readUInt16LE(at + 28);
    const extra = zip.readUInt16LE(at + 30);
    const comment = zip.readUInt16LE(at + 32);
    entries.push({
      method: zip.readUInt16LE(at + 10),
      packed: zip.readUInt32LE(at + 20),
      size: zip.readUInt32LE(at + 24),
      local: zip.readUInt32LE(at + 42),
      path: zip.toString('utf8', at + 46, at + 46 + nameLength),
    });
    at += 46 + nameLength + extra + comment;
  }
  return entries;
}

/** A path inside the zip that stays inside the folder it unpacks to, with forward slashes. */
export function safeZipPath(path: string): string {
  const clean = path.replaceAll('\\', '/');
  if (
    clean.startsWith('/') ||
    /^[a-z]:/i.test(clean) ||
    clean.split('/').some((part) => part === '..') ||
    clean.includes('\0')
  )
    throw new ZipRefused('path', path);
  return clean;
}

function unpack(zip: Buffer, entry: ZipListed): Buffer {
  const at = entry.local;
  if (at + 30 > zip.length || zip.readUInt32LE(at) !== LOCAL) throw new ZipRefused('invalid');
  const start = at + 30 + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28);
  const packed = zip.subarray(start, start + entry.packed);
  if (entry.method === 0) {
    // Stored: exactly the size the directory declares, as the budget charged.
    if (packed.length !== entry.size) throw new ZipRefused('invalid');
    return Buffer.from(packed);
  }
  if (entry.method !== 8) throw new ZipRefused('invalid');
  try {
    const bytes = inflateRawSync(packed, { maxOutputLength: Math.max(1, entry.size) });
    if (bytes.length !== entry.size) throw new ZipRefused('invalid');
    return bytes;
  } catch (cause) {
    throw cause instanceof ZipRefused ? cause : new ZipRefused('bytes');
  }
}

/** The zip's files (folders left out), paths checked, nothing unpacked yet. */
export function listZip(zip: Buffer): ZipListed[] {
  return listEntries(zip)
    .map((entry) => ({ ...entry, path: safeZipPath(entry.path) }))
    .filter((entry) => !entry.path.endsWith('/'));
}

/** One listed entry's bytes, never more than the size its directory declares. */
export const unpackZipEntry = (zip: Buffer, entry: ZipListed): Buffer => unpack(zip, entry);

/** The zip's files, refused whole past the limits (checked before anything is unpacked). */
export function readZip(zip: Buffer, limits: ZipLimits): ZipEntry[] {
  const files = listZip(zip);
  if (files.length > limits.files) throw new ZipRefused('files');
  if (files.reduce((sum, entry) => sum + entry.size, 0) > limits.bytes)
    throw new ZipRefused('bytes');
  return files.map((entry) => ({ path: entry.path, bytes: unpack(zip, entry) }));
}

/** One named entry, for formats that are zips (a `.docx`); undefined when it is not there. */
export function readZipEntry(zip: Buffer, name: string, maxBytes: number): Buffer | undefined {
  const entry = listEntries(zip).find((item) => item.path === name);
  if (!entry) return undefined;
  if (entry.size > maxBytes) throw new ZipRefused('bytes');
  return unpack(zip, entry);
}
