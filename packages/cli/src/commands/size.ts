import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { track } from '../usage.ts';
import { docLocale, docSizeWarnings, isProcessDoc } from './size-docs.ts';

/** Source files stay under this many lines (AGENTS.md: small files, one job each). */
export const MAX_LINES = 300;
/** A file over the limit may carry this marker near its top until it is split. */
export const PENDING = 'ape-size: split pending';

const SOURCE = /\.(ts|tsx|js|mjs)$/;
/** Tests and data are exempt: catalogs, token tables, icon lists, migrations, fixtures, templates. */
const EXEMPT =
  /\.test\.|\.d\.ts$|(^|\/)(locales|i18n|migrations|fixtures|templates|themes)\/|(^|\/)(icons|strings\.en)\.ts$/;

export interface SizeReport {
  over: string[];
  pending: string[];
}

/** Which files pass the limit, and which of those are marked as waiting to be split. */
export function checkSizes(files: readonly { path: string; text: string }[]): SizeReport {
  const report: SizeReport = { over: [], pending: [] };
  for (const { path, text } of files) {
    if (!SOURCE.test(path) || EXEMPT.test(path)) continue;
    const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
    if (lines <= MAX_LINES) continue;
    const entry = `${lines} ${path}`;
    if (text.slice(0, 300).includes(PENDING)) report.pending.push(entry);
    else report.over.push(entry);
  }
  return report;
}

/** The repository's tracked files, and new ones not ignored. */
const listFiles = (dir: string): string[] =>
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: dir,
    encoding: 'utf8',
  }).split('\n');

/** The size report of the repository at `dir`: its tracked source files, and new ones not ignored. */
export function sizeReport(dir: string, listed: readonly string[] = listFiles(dir)): SizeReport {
  const files = listed
    .filter((path) => SOURCE.test(path))
    .flatMap((path) => {
      try {
        return [{ path, text: readFileSync(join(dir, path), 'utf8') }];
      } catch {
        return []; // deleted, still in the index
      }
    });
  return checkSizes(files);
}

/** The process documents among `listed`, with their sizes in bytes. */
function docFiles(dir: string, listed: readonly string[]) {
  return listed.filter(isProcessDoc).flatMap((path) => {
    try {
      return [{ path, bytes: statSync(join(dir, path)).size }];
    } catch {
      return []; // deleted, still in the index
    }
  });
}

/**
 * `ape size`: warn (never fail) on process documents past their size, and fail when a source file
 * in this repository passes the limit.
 */
export function size(dir = process.cwd()): void {
  const listed = listFiles(dir);
  const { over, pending } = sizeReport(dir, listed);
  for (const line of docSizeWarnings(docFiles(dir, listed), docLocale())) console.log(line);
  if (pending.length > 0) {
    const files = pending.length === 1 ? '1 file' : `${pending.length} files`;
    console.log(`${files} over ${MAX_LINES} lines waiting to be split (marked "${PENDING}").`);
  }
  if (over.length > 0) {
    console.error(`Over ${MAX_LINES} lines; split by job (AGENTS.md):\n  ${over.join('\n  ')}`);
    process.exitCode = 1;
  }
  track('check_finished', { kind: 'sizes', ok: over.length === 0 });
}
