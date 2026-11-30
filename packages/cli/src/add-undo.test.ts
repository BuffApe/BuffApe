import { spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { add } from './commands/extension/add.ts';
import { InstallError, installReason, realSteps, type Steps } from './commands/extension/steps.ts';

vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  return { ...actual, spawnSync: vi.fn(actual.spawnSync) };
});
const native = await vi.importActual<typeof import('node:child_process')>('node:child_process');
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  return { ...actual, writeFile: vi.fn(actual.writeFile) };
});

vi.mock('./commands/extension/preflight.ts', () => ({ preflight: vi.fn() }));
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  loadEnv: () => ({ APE_ENV: 'development' }),
}));

const work = mkdtempSync(join(tmpdir(), 'ape-add-undo-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));
let made = 0;
const name = '@buffcore/undo-test';
const integrity =
  'ERR_PNPM_TARBALL_INTEGRITY  Got unexpected checksum: wanted sha512-old, got sha512-new';

function product(previous?: string, lock = true) {
  const root = join(work, `product-${made++}`);
  mkdirSync(join(root, 'apps', 'api'), { recursive: true });
  writeFileSync(join(root, 'package.json'), '{"private":true}');
  writeFileSync(join(root, 'buffcore.config.ts'), "export default { name: 'demo' };");
  writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n');
  const api = join(root, 'apps', 'api', 'package.json');
  const dependencies = previous ? { [name]: previous } : {};
  // Deliberately different formatting: rollback must preserve bytes, not just parsed JSON.
  writeFileSync(api, `${JSON.stringify({ name: 'demo-api', dependencies }, null, 4)}\r\n`);
  const lockfile = join(root, 'pnpm-lock.yaml');
  if (lock) writeFileSync(lockfile, "# original\r\nlockfileVersion: '9.0'\r\n");
  const steps: Steps = {
    install: vi.fn(),
    ask: async () => true,
    migrate: async () => {},
    tables: async () => ({ held: [], reverted: [] }),
    log: () => {},
    refuseWhileDev: () => {},
    interactive: false,
  };
  return { root, api, lockfile, steps };
}

function fakePnpm(script: string) {
  const dir = join(work, `pnpm-${made++}`);
  mkdirSync(dir);
  writeFileSync(join(dir, 'pnpm.cjs'), script);
  const windows = process.platform === 'win32';
  writeFileSync(
    join(dir, windows ? 'pnpm.cmd' : 'pnpm'),
    windows
      ? `@"${process.execPath}" "%~dp0pnpm.cjs" %*\r\n`
      : `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/pnpm.cjs" "$@"\n`,
    { mode: 0o755 },
  );
  return dir;
}

function captureInstall(dir: string) {
  vi.mocked(spawnSync).mockImplementationOnce((command, args, options) => {
    const stdout = openSync(join(dir, 'stdout'), 'w');
    const stderr = openSync(join(dir, 'stderr'), 'w');
    try {
      return native.spawnSync(command, args as string[], {
        ...options,
        env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}` },
        stdio: ['ignore', stdout, stderr, 'pipe'],
      });
    } finally {
      closeSync(stdout);
      closeSync(stderr);
    }
  });
}

describe('ape add early install rollback', () => {
  it.each([undefined, '0.1.0'])(
    'restores bytes after an integrity failure (previous: %s)',
    async (previous) => {
      const { root, api, lockfile, steps } = product(previous);
      const before = [readFileSync(api), readFileSync(lockfile)];
      steps.install = vi.fn(() => {
        expect(JSON.parse(readFileSync(api, 'utf8')).dependencies[name]).toBe('0.2.0');
        writeFileSync(lockfile, 'partial install\n');
        throw new InstallError(integrity);
      });
      const failure = add(`${name}@0.2.0`, { yes: true }, steps, root);
      await expect(failure).rejects.toThrow(
        /install failed.*ERR_PNPM_TARBALL_INTEGRITY.*Got unexpected checksum/s,
      );
      await expect(failure).rejects.toThrow(
        'apps/api/package.json and pnpm-lock.yaml were put back',
      );
      const error = await failure.catch((error: Error) => error);
      expect((error as Error).message.match(/failed/g)).toHaveLength(1);
      expect([readFileSync(api), readFileSync(lockfile)]).toEqual(before);
      expect(steps.install).toHaveBeenCalledTimes(1);
    },
  );

  it('puts the dependency and lockfile back when a successful install has no folder', async () => {
    const { root, api, lockfile, steps } = product();
    const before = [readFileSync(api), readFileSync(lockfile)];
    steps.install = vi.fn(() => writeFileSync(lockfile, 'changed by successful install\n'));
    await expect(add(`${name}@0.2.0`, { yes: true }, steps, root)).rejects.toThrow(
      'check its name, then run ape add again',
    );
    expect([readFileSync(api), readFileSync(lockfile)]).toEqual(before);
    expect(steps.install).toHaveBeenCalledTimes(1);
  });

  it('removes a newly created lockfile when the failed install started without one', async () => {
    const { root, api, lockfile, steps } = product(undefined, false);
    const before = readFileSync(api);
    steps.install = vi.fn(() => {
      writeFileSync(lockfile, 'partial install\n');
      throw new Error(integrity);
    });
    await expect(add(`${name}@0.2.0`, { yes: true }, steps, root)).rejects.toThrow(integrity);
    expect(readFileSync(api)).toEqual(before);
    expect(existsSync(lockfile)).toBe(false);
    expect(steps.install).toHaveBeenCalledTimes(1);
  });

  it('reports the original install error and still restores the lockfile when package restore fails', async () => {
    const { root, lockfile, steps } = product();
    const before = readFileSync(lockfile);
    const original = new InstallError(integrity);
    steps.install = vi.fn(() => {
      writeFileSync(lockfile, 'partial install\n');
      vi.mocked(writeFile).mockRejectedValueOnce(new Error('restore failed'));
      throw original;
    });
    const failure = add(`${name}@0.2.0`, { yes: true }, steps, root);
    await expect(failure).rejects.toBe(original);
    expect(readFileSync(lockfile)).toEqual(before);
    expect(steps.install).toHaveBeenCalledTimes(1);
  });
});

describe('pnpm install output', () => {
  it.each([
    [`Downloading\r\n\u001b[31m${integrity}\u001b[0m\r\nMore help\r\n`, integrity],
    ['Progress\rFinishing\r\nLast reason\r\n\r\n', 'Last reason'],
    ['', 'see its output above.'],
    [`\u0000\u001b[31m\u202e${integrity}\u2066\u001b[0m\u0007`, integrity],
    [`ERR_PNPM_TEST ${'x'.repeat(1000)}`, `ERR_PNPM_TEST ${'x'.repeat(1000)}`.slice(0, 300)],
  ])('picks the error line from captured output (%s)', (output, expected) => {
    expect(installReason(output)).toBe(expected);
  });

  it.each([0, 1])('streams and captures stdout and stderr (exit %s)', (status) => {
    const dir = fakePnpm(`
      process.stdout.write('Progress\\n');
      process.stderr.write(${JSON.stringify(`${integrity}\n`)});
      process.stdout.write('Last line\\n');
      process.exitCode = ${status};
    `);
    captureInstall(dir);
    if (status) expect(() => realSteps.install(dir)).toThrow(`pnpm install failed: ${integrity}`);
    else expect(() => realSteps.install(dir)).not.toThrow();
    expect(readFileSync(join(dir, 'stdout'), 'utf8')).toBe('Progress\nLast line\n');
    expect(readFileSync(join(dir, 'stderr'), 'utf8')).toContain(integrity);
  });

  it('updates the lockfile even where CI is set, since add and remove change package.json', () => {
    const dir = fakePnpm(`process.stdout.write(process.argv.slice(2).join(' '));`);
    captureInstall(dir);
    expect(() => realSteps.install(dir)).not.toThrow();
    expect(readFileSync(join(dir, 'stdout'), 'utf8')).toBe('install --no-frozen-lockfile');
  });

  it('succeeds when pnpm prints more than 1 MiB and captures only a bounded tail', () => {
    const dir = fakePnpm(`
      process.stdout.write('x'.repeat(2 * 1024 * 1024));
      process.stdout.write('\\nDone\\n');
    `);
    captureInstall(dir);
    expect(() => realSteps.install(dir)).not.toThrow();
    expect(readFileSync(join(dir, 'stdout')).byteLength).toBeGreaterThan(1024 * 1024);
    const captured = vi.mocked(spawnSync).mock.results.at(-1)?.value.output[3] as Buffer;
    expect(captured.byteLength).toBeLessThanOrEqual(64 * 1024);
    expect(captured.toString()).toMatch(/Done\n$/);
  });
});
