import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { SECRET_FILE } from '../check-secrets.ts';

/**
 * What `ape extension pack` may ship, as an allow-list: a file it can read as text (UTF-8, or
 * UTF-16 with its byte-order mark), or an image or font whose printable runs it scans. Anything
 * else (an archive, another binary, a file that does not decode) is refused and named. Dotfiles
 * and dot-folders never ship, except a few known to hold no data; nor do credential, key and
 * certificate files. Each file is read once: the bytes scanned are the bytes written.
 */
export interface PackFile {
  file: string;
  bytes: Buffer;
  /** The text the rules read: the file's own, or an image's or font's printable runs. */
  text: string;
}
export type Unshippable = { file: string; why: 'hidden' | 'secretFile' | 'notText' };

/** Built output and installed packages are not the package's own; they are neither read nor shipped. */
const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'coverage']);
const SAFE_DOTFILES = new Set(['.gitignore', '.npmignore', '.editorconfig']);
/** Credentials, keys and certificates by their name, beyond `ape check secrets`' own list. */
const SECRET_NAME =
  /(^|\/)(credentials[^/]*\.json|secrets\.(ya?ml|json)|service-account[^/]*\.json|kubeconfig|\.envrc|\.npmrc|\.dev\.vars|id_[a-z0-9]+)$|\.(pem|key|crt|cer|der|p8|p12|pfx|ppk|jks|keystore|kdbx|gpg|asc|tfstate|tfstate\.backup)$/i;
/**
 * Images and fonts may ship; their printable runs are scanned. Compressed data (woff2, a PNG's
 * zTXt and iTXt chunks) cannot be read that way, so woff2 is not on the list.
 */
const MEDIA = /\.(png|jpe?g|gif|webp|avif|ico|woff|ttf|otf)$/i;
/** Compressed by their kind, whatever their bytes look like: never shipped. */
const COMPRESSED = /\.(woff2|zip|gz|tgz|tar|7z|rar|jar|br|zst|xz|bz2)$/i;

async function walk(dir: string, at: string, out: string[]): Promise<void> {
  for (const entry of await readdir(at, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const path = join(at, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) await walk(dir, path, out);
    } else if (entry.isFile()) out.push(relative(dir, path).split(sep).join('/'));
  }
}

/** The file's text, or null when it is not text: UTF-16 by its mark, else strict UTF-8 with no NUL. */
export function decode(bytes: Buffer): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.subarray(2).toString('utf16le');
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    const swapped = Buffer.from(bytes.subarray(2));
    swapped.swap16();
    return swapped.toString('utf16le');
  }
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Printable ASCII runs of 6 or more, one a line: what `strings` would show of a binary. */
const runs = (bytes: Buffer) =>
  (bytes.toString('latin1').match(/[\x20-\x7e]{6,}/g) ?? []).join('\n');

export async function readPackage(dir: string) {
  const names: string[] = [];
  await walk(dir, dir, names);
  const files: PackFile[] = [];
  const refused: Unshippable[] = [];
  for (const file of names.sort()) {
    if (file.split('/').some((part) => part.startsWith('.') && !SAFE_DOTFILES.has(part))) {
      refused.push({
        file,
        why: SECRET_FILE.test(file) || SECRET_NAME.test(file) ? 'secretFile' : 'hidden',
      });
      continue;
    }
    if (SECRET_FILE.test(file) || SECRET_NAME.test(file)) {
      refused.push({ file, why: 'secretFile' });
      continue;
    }
    if (COMPRESSED.test(file)) {
      refused.push({ file, why: 'notText' });
      continue;
    }
    const bytes = await readFile(join(dir, file));
    const text = MEDIA.test(file) ? runs(bytes) : decode(bytes);
    if (text === null) refused.push({ file, why: 'notText' });
    else files.push({ file, bytes, text });
  }
  return { files, refused };
}
