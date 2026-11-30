import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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

/** The size report of the repository at `dir`: its tracked source files, and new ones not ignored. */
export function sizeReport(dir: string): SizeReport {
  const listed = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: dir,
    encoding: 'utf8',
  });
  const files = listed
    .split('\n')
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

/** `ape size`: fail when a source file in this repository passes the limit. */
export function size(dir = process.cwd()): void {
  const { over, pending } = sizeReport(dir);
  if (pending.length > 0) {
    const files = pending.length === 1 ? '1 file' : `${pending.length} files`;
    console.log(`${files} over ${MAX_LINES} lines waiting to be split (marked "${PENDING}").`);
  }
  if (over.length > 0) {
    console.error(`Over ${MAX_LINES} lines; split by job (AGENTS.md):\n  ${over.join('\n  ')}`);
    process.exitCode = 1;
  }
}
