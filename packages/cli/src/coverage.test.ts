import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { coverage, coverageTable } from './commands/coverage.ts';

describe('ape coverage', () => {
  it('prints one aligned line per package', () => {
    const table = coverageTable([
      { name: '@buffcore/db', lines: 91.234, branches: 80, functions: 100 },
      { name: 'playground', lines: 5, branches: 0, functions: 12.5 },
    ]);
    expect(table.split('\n')).toEqual([
      'package           lines   branches  functions',
      '@buffcore/db      91.2%      80.0%     100.0%',
      'playground         5.0%       0.0%      12.5%',
    ]);
  });

  describe('in a repository', () => {
    let dir = '';
    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
      process.exitCode = undefined;
      vi.restoreAllMocks();
    });

    const write = (path: string, value: unknown) => {
      mkdirSync(join(dir, path, '..'), { recursive: true });
      writeFileSync(join(dir, path), JSON.stringify(value));
    };
    const pct = (n: number) => ({ pct: n });

    it("reads each package's last summary, and says so when there is none", () => {
      dir = mkdtempSync(join(tmpdir(), 'ape-coverage-'));
      execFileSync('git', ['init', '-q'], { cwd: dir });
      writeFileSync(join(dir, '.gitignore'), 'coverage/\n');
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      write('packages/a/package.json', { name: '@x/a' });
      write('packages/b/package.json', { name: '@x/b' });

      coverage(dir);
      expect([process.exitCode, String(error.mock.calls[0]?.[0])]).toEqual([
        1,
        'No coverage yet: run pnpm test first.',
      ]);

      const total = { lines: pct(90), branches: pct(75.5), functions: pct(100) };
      write('packages/a/coverage/coverage-summary.json', { total });
      coverage(dir);
      expect(String(log.mock.calls[0]?.[0]).split('\n')).toEqual([
        'package      lines   branches  functions',
        '@x/a         90.0%      75.5%     100.0%',
      ]);
    });
  });
});
