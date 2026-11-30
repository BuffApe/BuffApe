import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** What one package's last test run covered, in percent. */
export interface PackageCoverage {
  name: string;
  lines: number;
  branches: number;
  functions: number;
}

/** The report: one line per package, columns aligned. */
export function coverageTable(rows: readonly PackageCoverage[]): string {
  const width = Math.max('package'.length, ...rows.map((row) => row.name.length));
  const line = (name: string, ...columns: string[]) =>
    name.padEnd(width) + columns.map((column) => column.padStart(11)).join('');
  const pct = (n: number) => `${n.toFixed(1)}%`;
  return [
    line('package', 'lines', 'branches', 'functions'),
    ...rows.map((row) => line(row.name, pct(row.lines), pct(row.branches), pct(row.functions))),
  ].join('\n');
}

/**
 * The coverage of each package in the repository at `dir` from its last test run (the json
 * summary that `vitest run --coverage` writes to `coverage/`).
 */
export function coverageRows(dir: string): PackageCoverage[] {
  const listed = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: dir,
    encoding: 'utf8',
  });
  return listed
    .split('\n')
    .filter((path) => /(^|\/)package\.json$/.test(path))
    .flatMap((path) => {
      const summary = join(dir, dirname(path), 'coverage', 'coverage-summary.json');
      if (!existsSync(summary)) return [];
      const { name } = JSON.parse(readFileSync(join(dir, path), 'utf8')) as { name: string };
      const { total } = JSON.parse(readFileSync(summary, 'utf8'));
      const row: PackageCoverage = {
        name,
        lines: total.lines.pct,
        branches: total.branches.pct,
        functions: total.functions.pct,
      };
      return [row];
    });
}

/** `ape coverage`: the coverage of each package from its last test run, one line per package. */
export function coverage(dir = process.cwd()): void {
  const rows = coverageRows(dir);
  if (rows.length === 0) {
    console.error('No coverage yet: run pnpm test first.');
    process.exitCode = 1;
    return;
  }
  console.log(coverageTable(rows));
}
