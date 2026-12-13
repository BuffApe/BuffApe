import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ upgrade: [] as unknown[], root: '' }));
vi.mock('./commands/link.ts', () => ({ repoRoot: () => calls.root }));
vi.mock('./commands/upgrade.ts', () => ({
  upgrade: async (options: unknown) => void calls.upgrade.push(options),
}));

const { upgradeCommand } = await import('./commands/upgrade-check.ts');

beforeEach(() => {
  calls.root = mkdtempSync(join(tmpdir(), 'ape-latest-'));
  calls.upgrade = [];
  vi.stubEnv('APE_CONFIG_HOME', join(calls.root, 'config'));
  // Never this computer's own ~/.npmrc.
  vi.stubEnv('NPM_CONFIG_USERCONFIG', join(calls.root, 'no-user.npmrc'));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(calls.root, { recursive: true, force: true });
});

it('--to latest takes the newest release the registry names; a version passes through', async () => {
  const server = createServer((_request, response) =>
    response.end(JSON.stringify({ version: '0.9.2' })),
  );
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  vi.stubEnv('npm_config_registry', `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  try {
    await upgradeCommand({ to: 'latest', json: true });
    await upgradeCommand({ to: '0.9.1' });
  } finally {
    await new Promise((done) => server.close(done));
  }
  expect(calls.upgrade).toEqual([{ to: '0.9.2', json: true }, { to: '0.9.1' }]);
});

it('needs --to or --check, and says so when the newest release cannot be read', async () => {
  await expect(upgradeCommand({})).rejects.toThrow('--to <version>');
  vi.stubEnv('npm_config_registry', 'http://127.0.0.1:9/');
  await expect(upgradeCommand({ to: 'latest' })).rejects.toThrow("Couldn't read the newest");
  expect(calls.upgrade).toEqual([]);
});

it('--check prints what is new and changes nothing', async () => {
  writeFileSync(join(calls.root, 'buffcore.config.ts'), "export default { buffcore: '0.9.0' };\n");
  const server = createServer((_request, response) =>
    response.end(JSON.stringify({ version: '0.9.0' })),
  );
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  vi.stubEnv('npm_config_registry', `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    await upgradeCommand({ check: true });
  } finally {
    await new Promise((done) => server.close(done));
  }
  expect(String(log.mock.calls[0]?.[0])).toContain('0.9.0 is the newest release.');
  expect(calls.upgrade).toEqual([]);
  log.mockRestore();
});
