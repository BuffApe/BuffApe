import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { databaseWorkers, maxWorkers, testWorkers } from '../templates/product/vitest.shared.ts';

const GiB = 1024 ** 3;
const template = (file: string) =>
  readFileSync(new URL(`../templates/product/${file}`, import.meta.url), 'utf8');

afterEach(() => vi.unstubAllEnvs());

it.for([
  { memory: 4, cores: 4, workers: 1 },
  { memory: 8, cores: 4, workers: 1 },
  { memory: 16, cores: 8, workers: 2 },
  { memory: 128, cores: 32, workers: 21 },
  { memory: 128, cores: 8, workers: 7 },
  { memory: 2.5, cores: 4, workers: 1 },
  { memory: 64, cores: 1, workers: 1 },
])('gives $workers worker(s) per task at $memory GiB with $cores cores', (box) => {
  vi.stubEnv('VITEST_MAX_WORKERS', '');
  expect(testWorkers(box.memory * GiB, box.cores)).toBe(box.workers);
});

it('gives cores less one on a large box when memory allows', () => {
  vi.stubEnv('VITEST_MAX_WORKERS', '');
  expect(testWorkers(512 * GiB, 32)).toBe(31);
  expect(testWorkers(128 * GiB, 32, 1)).toBe(31);
});

it('lets a positive whole VITEST_MAX_WORKERS win and ignores anything else', () => {
  vi.stubEnv('VITEST_MAX_WORKERS', '5');
  expect(testWorkers(4 * GiB, 4)).toBe(5);
  for (const invalid of ['0', '-2', '1.5', 'many', '50%']) {
    vi.stubEnv('VITEST_MAX_WORKERS', invalid);
    expect(testWorkers(16 * GiB, 8)).toBe(2);
  }
});

it('uses the memory rule in the API, admin and app test configs', () => {
  expect(template('vitest.shared.ts')).toContain('export const maxWorkers = testWorkers();');
  for (const file of ['apps/admin/vitest.config.ts', 'apps/app/vitest.config.mts']) {
    const config = template(file);
    expect(config).toContain("import { coverage, maxWorkers } from '../../vitest.shared.ts';");
    expect(config).toMatch(/viewTests\(\{\n\s+maxWorkers,$/m);
  }
  expect(template('vitest.shared.ts')).toContain(
    'export const databaseWorkers = Math.min(testWorkers(), 2);',
  );
  const api = template('apps/api/vitest.config.ts');
  expect(api).toContain("import { coverage, databaseWorkers } from '../../vitest.shared.ts';");
  expect(api).toMatch(/^\s+maxWorkers: databaseWorkers,$/m);
});

it('caps database workers at 2 and below the memory rule', async () => {
  expect(databaseWorkers).toBe(Math.min(maxWorkers, 2));
  expect(databaseWorkers).toBeLessThanOrEqual(2);
  vi.stubEnv('VITEST_MAX_WORKERS', '1');
  vi.resetModules();
  const fresh = await import('../templates/product/vitest.shared.ts');
  expect(fresh.databaseWorkers).toBe(1);
  vi.stubEnv('VITEST_MAX_WORKERS', '9');
  vi.resetModules();
  expect((await import('../templates/product/vitest.shared.ts')).databaseWorkers).toBe(2);
});
