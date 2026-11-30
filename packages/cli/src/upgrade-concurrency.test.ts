import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import { shellSteps } from './commands/upgrade.ts';

interface Interval {
  start: number;
  end: number;
}

function peak(intervals: Interval[]): number {
  return Math.max(
    ...intervals.map(
      ({ start }) => intervals.filter((other) => other.start <= start && start < other.end).length,
    ),
  );
}

it.each([
  { flag: '', env: undefined, packages: 2 },
  { flag: '', env: '1', packages: 1 },
  { flag: ' --concurrency=1', env: '8', packages: 1 },
  { flag: ' --concurrency=8', env: undefined, packages: 2 },
  { flag: ' --concurrency 8', env: '1', packages: 1 },
])(
  'caps the actual Turbo and Vitest runs ($flag, TURBO_CONCURRENCY=$env)',
  ({ flag, env, packages }) => {
    const root = mkdtempSync(join(tmpdir(), 'ape-upgrade-concurrency-'));
    const manifest = JSON.stringify({
      name: 'upgrade-fixture',
      private: true,
      packageManager: 'pnpm@9.15.4',
      scripts: { test: `turbo run test${flag}` },
    });
    try {
      writeFileSync(join(root, 'package.json'), manifest);
      writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
      writeFileSync(join(root, 'turbo.json'), '{"tasks":{"test":{"cache":false}}}');
      writeFileSync(
        join(root, 'record-package.mjs'),
        `import { writeFileSync } from 'node:fs';

export default ({ config }) => {
  const start = Date.now();
  return () => writeFileSync('package-interval.json', JSON.stringify({
    start, end: Date.now(), workers: config.maxWorkers,
  }));
};
`,
      );
      const dirs = ['one', 'two', 'three'].map((name) => {
        const dir = join(root, 'packages', name);
        mkdirSync(dir, { recursive: true });
        writeFileSync(
          join(dir, 'package.json'),
          JSON.stringify({ name, scripts: { test: 'vitest run' } }),
        );
        writeFileSync(
          join(dir, 'vitest.config.mjs'),
          "export default { test: { globals: true, maxWorkers: 4, globalSetup: '../../record-package.mjs' } };",
        );
        for (const file of ['a', 'b', 'c']) {
          writeFileSync(
            join(dir, `${file}.test.mjs`),
            `import { writeFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

test('records when the file is active', async () => {
  const start = Date.now();
  await wait(700);
  writeFileSync('${file}-interval.json', JSON.stringify({ start, end: Date.now() }));
});
`,
          );
        }
        return dir;
      });
      const bin = fileURLToPath(new URL('../../../node_modules/.bin/', import.meta.url));
      vi.stubEnv('PATH', [bin, process.env.PATH ?? process.env.Path].join(delimiter));
      vi.stubEnv('TURBO_CONCURRENCY', env);
      vi.stubEnv('VITEST_MAX_WORKERS', undefined);
      vi.stubEnv('TURBO_CACHE', 'local:rw');
      vi.stubEnv('TURBO_TELEMETRY_DISABLED', '1');
      vi.stubEnv('TURBO_NO_UPDATE_NOTIFIER', '1');
      vi.stubEnv('npm_config_offline', 'true');

      expect(shellSteps.test(root)).toBe(true);

      const intervals = dirs.map(
        (dir) =>
          JSON.parse(readFileSync(join(dir, 'package-interval.json'), 'utf8')) as Interval & {
            workers: number;
          },
      );
      const files = dirs.flatMap((dir) =>
        ['a', 'b', 'c'].map(
          (file) =>
            JSON.parse(readFileSync(join(dir, `${file}-interval.json`), 'utf8')) as Interval,
        ),
      );
      expect(peak(intervals)).toBe(packages);
      expect(intervals.map(({ workers }) => workers)).toEqual([2, 2, 2]);
      expect(peak(files)).toBeLessThanOrEqual(packages * 2);
      expect(readFileSync(join(root, 'package.json'), 'utf8')).toBe(manifest);
    } finally {
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
  },
  30_000,
);
