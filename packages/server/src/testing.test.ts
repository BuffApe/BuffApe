import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { testEnv } from './testing.ts';

const services = {
  DATABASE_URL: 'postgres://192.0.2.1/product',
  REDIS_URL: 'redis://192.0.2.2:6379',
  APE_S3_ENDPOINT: 'http://192.0.2.3:9000',
  APE_S3_ACCESS_KEY: 'product-test-key',
  APE_S3_SECRET_KEY: 'product-test-secret',
  APE_S3_BUCKET: 'product-bucket',
  APE_REDIS_PREFIX: 'product:',
};
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'server-test-services-'));
  writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages: []\n');
  writeFileSync(join(root, 'package.json'), '{"name":"product"}');
  for (const key of Object.keys(services)) vi.stubEnv(key, undefined);
  const child = join(root, 'apps', 'api');
  mkdirSync(child, { recursive: true });
  vi.spyOn(process, 'cwd').mockReturnValue(child);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

function example() {
  writeFileSync(
    join(root, '.env.example'),
    Object.entries(services)
      .map(([key, value]) => `${key}=${value}`)
      .join('\n'),
  );
}

it('takes every service and the optional prefix from the product example', () => {
  example();
  expect(testEnv()).toMatchObject(services);
});

it('fails at once naming DATABASE_URL and the product file with neither file present', () => {
  expect(() => testEnv()).toThrow(`Set DATABASE_URL in the environment or ${join(root, '.env')}.`);
});

it.each([
  'REDIS_URL',
  'APE_S3_ENDPOINT',
  'APE_S3_ACCESS_KEY',
  'APE_S3_SECRET_KEY',
  'APE_S3_BUCKET',
])('names a missing %s instead of using BuffCore services', (missing) => {
  const overrides = { ...services };
  delete overrides[missing as keyof typeof services];
  expect(() => testEnv(overrides)).toThrow(
    `Set ${missing} in the environment or ${join(root, '.env')}.`,
  );
});

it('takes the environment before files, and explicit overrides before the environment', () => {
  example();
  writeFileSync(join(root, '.env'), 'REDIS_URL=redis://192.0.2.4:6379\n');
  expect(testEnv().REDIS_URL).toBe('redis://192.0.2.4:6379');
  vi.stubEnv('REDIS_URL', 'redis://192.0.2.5:6379');
  expect(testEnv().REDIS_URL).toBe('redis://192.0.2.5:6379');
  expect(testEnv({ REDIS_URL: 'redis://192.0.2.6:6379' }).REDIS_URL).toBe('redis://192.0.2.6:6379');
});

it('accepts complete explicit service overrides without repository service files', () => {
  expect(testEnv(services)).toMatchObject(services);
});

it('keeps an absent Redis prefix optional', () => {
  const { APE_REDIS_PREFIX: _, ...withoutPrefix } = services;
  expect(testEnv(withoutPrefix).APE_REDIS_PREFIX).toBeUndefined();
});
