// Bringing files into `plan/sources/`: the one implementation the command and the studio's upload
// share. Every check runs before anything is written, so a refusal leaves the folder as it was:
// paths that stay inside with names every disk keeps, one budget for the caps over what is there
// plus everything that comes (charged before each zip entry is unpacked), no file/folder clash,
// and the repository's secret rules over every file read as text.
import { lstatSync, mkdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { allowedValues, isSkipped, SECRET_FILE, secretHits } from '../check-secrets.ts';
import { Budget } from './budget.ts';
import { cutLines, cuttableText } from './cut.ts';
import { docxMarkdown } from './docx.ts';
import {
  isReadKind,
  MAX_DOCX_XML,
  MAX_DOCX_XML_TOTAL,
  MAX_SOURCE_PATH,
  SOURCES_DIR,
  skippedName,
  unsafeName,
} from './limits.ts';
import { refuse } from './messages.ts';
import { listZip, unpackZipEntry, ZipRefused } from './zip.ts';

/** One file to bring in: its path inside `plan/sources/` (forward slashes) and its bytes. */
export interface SourceFile {
  path: string;
  bytes: Buffer;
}
export interface SourcesAdded {
  /** Every file written, paths relative to `plan/sources/`, Word's Markdown copies included. */
  added: string[];
  /** Written but of a kind agents don't read. */
  kept: string[];
  /** Left out: history, installed packages and hidden files. */
  skipped: string[];
}

/** A path that stays inside `plan/sources/`; the hidden or package parts say it is skipped. */
export function sourcePath(path: string): { path: string; skip: boolean } {
  // `.` parts (`./a.md`, `a/./b.md`, as some archivers write them) are dropped, not hidden.
  const slashed = path.replaceAll('\\', '/');
  const parts = slashed.split('/').filter((part) => part !== '.');
  const clean = parts.join('/');
  if (
    !clean ||
    slashed.startsWith('/') ||
    /^[a-z]:(\/|$)/i.test(clean) ||
    clean.includes('\0') ||
    parts.some((part) => part === '..' || part === '')
  )
    throw refuse('planSources.path', { path });
  if (parts.some(skippedName)) return { path: clean, skip: true };
  if (parts.some(unsafeName)) throw refuse('planSources.name', { path });
  // Every written file can be named to the agent: the `sources` attachment takes 500 characters.
  if (clean.length > MAX_SOURCE_PATH)
    throw refuse('planSources.long', { path: `${clean.slice(0, 60)}…`, max: MAX_SOURCE_PATH });
  return { path: clean, skip: false };
}

function copyNameOk(path: string): boolean {
  try {
    return !sourcePath(path).skip;
  } catch {
    return false;
  }
}

function zipRefusal(path: string, cause: unknown): Error {
  if (!(cause instanceof ZipRefused)) return cause as Error;
  return refuse(`planSources.zip.${cause.reason === 'path' ? 'path' : 'invalid'}`, {
    path,
    entry: cause.detail,
  });
}

/**
 * Word's Markdown copies share one XML allowance per addition (each file at most MAX_DOCX_XML,
 * all together MAX_DOCX_XML_TOTAL), so hostile documents cost a bounded time. A document past it,
 * or not a Word document after all, is kept as given, without a copy, and listed as not read.
 */
function docxCopier() {
  let left = MAX_DOCX_XML_TOTAL;
  return (bytes: Buffer): string | undefined => {
    if (left <= 0) return undefined;
    try {
      const markdown = docxMarkdown(bytes, Math.min(MAX_DOCX_XML, left), (size) => {
        left -= size;
      });
      return markdown;
    } catch {
      return undefined;
    }
  };
}

/** The files as they will be written: paths checked, zips unpacked, Word copies made, all charged. */
function expand(
  files: readonly SourceFile[],
  budget: Budget,
  skipped: string[],
  uncopied: string[],
): SourceFile[] {
  const out: SourceFile[] = [];
  const named = new Set<string>();
  const copy = docxCopier();
  // One path once per addition (case folded): a repeat is refused before it is charged or unpacked.
  const claim = (path: string) => {
    if (named.has(path.toLowerCase())) throw refuse('planSources.twice', { path });
    named.add(path.toLowerCase());
  };
  const keep = (file: SourceFile, charged = false) => {
    if (!charged) {
      claim(file.path);
      budget.charge(file.path, file.bytes.length);
    }
    out.push(file);
    if (!/\.docx$/i.test(file.path)) return;
    // The copy's own name follows the same rules (255 per part, 500 per path); a copy that could
    // not be named, or made, is left out and the Word file is listed as kept, not read.
    const markdown = copyNameOk(`${file.path}.md`) ? copy(file.bytes) : undefined;
    if (markdown === undefined) return void uncopied.push(file.path);
    const md = { path: `${file.path}.md`, bytes: Buffer.from(markdown) };
    claim(md.path);
    budget.charge(md.path, md.bytes.length);
    out.push(md);
  };
  const unzip = (zip: SourceFile) => {
    const folder = zip.path.replace(/\.zip$/i, '');
    try {
      for (const entry of listZip(zip.bytes)) {
        const inner = sourcePath(`${folder}/${entry.path}`);
        if (inner.skip) {
          skipped.push(inner.path);
          continue;
        }
        // Claimed and charged on its declared size before it is unpacked; it unpacks to exactly that.
        claim(inner.path);
        budget.charge(inner.path, entry.size);
        keep({ path: inner.path, bytes: unpackZipEntry(zip.bytes, entry) }, true);
      }
    } catch (cause) {
      throw zipRefusal(zip.path, cause);
    }
  };
  for (const file of files) {
    const checked = sourcePath(file.path);
    if (checked.skip) skipped.push(checked.path);
    else if (/\.zip$/i.test(checked.path)) unzip({ ...file, path: checked.path });
    else keep({ ...file, path: checked.path });
  }
  return out;
}

/**
 * The repository's secret rules over every file read as text. A file named in `cut` is copied
 * without its flagged lines when all are single-line secrets (cut.ts; the person's own file is not
 * changed); any other match refuses all.
 * Only a file brought as itself can be cut: a zip's entry or a Word file's copy can only be left out.
 */
function scanSecrets(
  root: string,
  files: SourceFile[],
  cut: ReadonlySet<string>,
  cuttable: ReadonlySet<string>,
): void {
  const allowed = allowedValues(root);
  for (const file of files) {
    const { path, bytes } = file;
    if (SECRET_FILE.test(path.toLowerCase())) throw refuse('planSources.secretFile', { path });
    if (isSkipped(path, bytes)) continue;
    const text = bytes.toString('utf8');
    const hits = secretHits(text, allowed);
    const [hit] = hits;
    if (!hit) continue;
    if (!cut.has(path)) {
      // Only whether a cut may be offered is decided here; nothing is cut unless it is asked for.
      const offer = cuttable.has(path) && cuttableText(text, hits);
      const refusal = refuse('planSources.secret', { path, line: hit.line, rule: hit.rule });
      refusal.secret = { path, line: hit.line, rule: hit.rule, cut: offer };
      throw refusal;
    }
    const copy = cutLines(text, hits, allowed);
    if (copy === undefined) throw refuse('planSources.cutNot', { path });
    file.bytes = Buffer.from(copy);
  }
}

/** The paths brought as themselves, whose stored bytes are the text scanned: never a zip or Word file. */
function asGiven(files: readonly SourceFile[]): Set<string> {
  const given = new Set<string>();
  for (const file of files) {
    const checked = sourcePath(file.path);
    if (!checked.skip && !/\.(zip|docx)$/i.test(checked.path)) given.add(checked.path);
  }
  return given;
}

const kind = (path: string) => {
  try {
    return statSync(path).isDirectory() ? 'folder' : 'file';
  } catch {
    return undefined;
  }
};

/** No path is a file in one place and a folder in another (on disk or in this addition). */
function checkClashes(dir: string, files: readonly SourceFile[]): void {
  const named = new Map<string, string>();
  for (const { path } of files) {
    const seen = named.get(path.toLowerCase());
    if (seen !== undefined && seen !== path) throw refuse('planSources.clash', { path });
    named.set(path.toLowerCase(), path);
  }
  for (const { path } of files) {
    const parts = path.split('/');
    for (let depth = 1; depth < parts.length; depth++) {
      const parent = parts.slice(0, depth).join('/');
      if (named.has(parent.toLowerCase()) || kind(join(dir, parent)) === 'file')
        throw refuse('planSources.clash', { path: parent });
    }
    if (kind(join(dir, path)) === 'folder') throw refuse('planSources.clash', { path });
  }
}

/** No link anywhere from the product's root down to the file: writing stays in this folder. */
function checkInside(root: string, path: string): void {
  let at = root;
  for (const part of `${SOURCES_DIR}/${path}`.split('/')) {
    at = join(at, part);
    try {
      if (lstatSync(at).isSymbolicLink()) throw refuse('planSources.path', { path });
    } catch (cause) {
      // Not there, or under a file (ENOTDIR on Linux, ENOENT on Windows): checkClashes refuses that.
      if (['ENOENT', 'ENOTDIR'].includes((cause as NodeJS.ErrnoException).code ?? '')) return;
      throw cause;
    }
  }
}

/**
 * Bring files into the product's `plan/sources/`; all or nothing. `cut` names files (paths as
 * given) to copy without the lines that look like secrets, instead of refusing them.
 */
export function addSources(
  root: string,
  files: readonly SourceFile[],
  cut: readonly string[] = [],
): SourcesAdded {
  const skipped: string[] = [];
  const dir = join(root, SOURCES_DIR);
  const uncopied: string[] = [];
  const ready = expand(files, new Budget(dir), skipped, uncopied);
  for (const file of ready) checkInside(root, file.path);
  checkClashes(dir, ready);
  const cuttable = asGiven(files);
  const cutting = new Set(cut.map((path) => sourcePath(path).path));
  for (const path of cutting) if (!cuttable.has(path)) throw refuse('planSources.cutNot', { path });
  scanSecrets(root, ready, cutting, cuttable);
  const base = realpathSync(root);
  for (const file of ready) {
    const target = join(dir, file.path);
    mkdirSync(dirname(target), { recursive: true });
    const inside = relative(base, realpathSync(dirname(target)));
    if (inside.startsWith('..') || isAbsolute(inside))
      throw refuse('planSources.path', { path: file.path });
    writeFileSync(target, file.bytes);
  }
  const added = ready.map((file) => file.path);
  // A Word file without its Markdown copy is kept, not read, like any kind agents can't read.
  return {
    added,
    kept: added.filter((path) => !isReadKind(path) || uncopied.includes(path)),
    skipped,
  };
}
