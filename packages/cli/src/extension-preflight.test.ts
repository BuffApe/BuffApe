import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { Catalog } from './commands/extension/catalog.ts';
import { preflight } from './commands/extension/preflight.ts';

vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  execFileSync: vi.fn(),
}));

const work = mkdtempSync(join(tmpdir(), 'ape-preflight-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());
let next = 0;
const write = (file: string, text: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const bytes = 'fixture tarball';

function fixture(name = '@buffcore/box', version = '0.8.1', installed = true) {
  const root = join(work, `product with spaces ${next++}`);
  const api = join(root, 'apps', 'api');
  const source = join(root, 'published');
  write(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n');
  write(join(root, 'package.json'), '{"type":"module"}');
  write(join(api, 'package.json'), '{"dependencies":{"@buffcore/server":"^0.8.0"}}');
  if (installed)
    write(join(api, 'node_modules', '@buffcore', 'server', 'package.json'), '{"version":"0.8.1"}');
  write(
    join(api, 'src', 'app.ts'),
    'export default { product: { name: "demo", buffcore: "0.8.0", platforms: ["web"], locales: ["en", "es"], features: [] }, modules: [] };',
  );
  write(
    join(source, 'package.json'),
    JSON.stringify({ name, version, type: 'module', exports: { '.': './index.js' } }),
  );
  write(
    join(source, 'index.js'),
    'export default { key: "box", description: "Stores boxes for a product.", scope: "app", extension: { reads: [], hosts: [] } };',
  );
  return { root, api, source, want: { name, version }, spec: `${name}@${version}` };
}

/** Capture logical tool arguments even through npm's Windows cmd wrapper. */
function tools(source: string) {
  const calls: { tool: string; args: string[]; cwd: string }[] = [];
  vi.mocked(execFileSync).mockImplementation((file, args, options) => {
    const npm = file === 'npm' || file.toLowerCase().endsWith('cmd.exe');
    const argv =
      file === 'npm' || !npm
        ? [...(args ?? [])]
        : (String(args?.at(-1)).match(/"[^"]*"|\S+/g) ?? [])
            .slice(1)
            .map((arg) => arg.replace(/^"|"$/g, ''));
    const cwd = String(options?.cwd);
    calls.push({ tool: npm ? 'npm' : file, args: argv, cwd });
    if (npm) {
      const index = argv.indexOf('--pack-destination');
      const stage = index < 0 ? cwd : String(argv[index + 1]);
      write(join(stage, 'box.tgz'), bytes);
      return '[{"filename":"box.tgz"}]';
    }
    cpSync(source, join(cwd, 'package'), { recursive: true });
    return '';
  });
  return calls;
}

describe('ape add registry preflight', { timeout: 30_000 }, () => {
  it('accepts first-party tarballs without tests at the installed API release, running no tools', async () => {
    const f = fixture();
    const calls = tools(f.source);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await preflight(f.want, f.api, f.root, f.spec);
    expect(calls).toEqual([]);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]?.[0]).toMatch(/@buffcore\/box@0\.8\.1.*checked/i);
  });

  it('also bypasses compatibility for an already installed matching first-party release', async () => {
    const f = fixture();
    cpSync(f.source, join(f.api, 'node_modules', '@buffcore', 'box'), { recursive: true });
    const calls = tools(f.source);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await preflight(f.want, f.api, f.root, f.spec);
    expect(calls).toEqual([]);
  });

  it.each([
    ['@buffcore/box', '0.8.2', true],
    ['@acme/box', '0.8.1', true],
    ['@buffcore-extra/box', '0.8.1', true],
    ['@buffcore/box', '0.8.1', false],
  ])(
    'checks %s@%s (server installed: %s), refusing missing tests',
    async (name, version, installed) => {
      const f = fixture(name, version, installed);
      const calls = tools(f.source);
      await expect(preflight(f.want, f.api, f.root, f.spec)).rejects.toThrow(/tests/);
      expect(calls.map((call) => call.tool)).toEqual(['npm', 'tar']);
    },
  );

  it('packs from the repository root into the API stage', async () => {
    const f = fixture('@acme/box');
    const calls = tools(f.source);
    await expect(preflight(f.want, f.api, f.api, f.spec)).rejects.toThrow(/tests/);
    const stage = calls[1]?.cwd ?? '';
    expect(dirname(stage)).toBe(f.api);
    expect(calls[0]).toEqual({
      tool: 'npm',
      cwd: f.root,
      args: ['pack', f.spec, '--ignore-scripts', '--json', '--pack-destination', stage],
    });
    if (process.platform === 'win32') {
      const [, args, options] = vi.mocked(execFileSync).mock.calls[0] ?? [];
      expect(args?.at(-1)).toContain(`"${stage}"`);
      expect(options).toMatchObject({ windowsVerbatimArguments: true });
    }
    expect(existsSync(stage)).toBe(false);
  });

  it('unpacks in the stage using relative paths without drive letters', async () => {
    const f = fixture('@acme/box');
    const calls = tools(f.source);
    await expect(preflight(f.want, f.api, f.root, f.spec)).rejects.toThrow(/tests/);
    const stage = calls[1]?.cwd ?? '';
    expect(calls[1]).toEqual({ tool: 'tar', cwd: stage, args: ['-xf', 'box.tgz', '-C', '.'] });
    for (const arg of calls[1]?.args ?? []) {
      expect(isAbsolute(arg)).toBe(false);
      expect(arg).not.toMatch(/[A-Za-z]:/);
    }
    expect(existsSync(stage)).toBe(false);
  });

  it('still checks repository source even when its first-party name and version match', async () => {
    const f = fixture();
    const calls = tools(f.source);
    await expect(preflight({ ...f.want, dir: f.source }, f.api, f.root, f.spec)).rejects.toThrow(
      /tests/,
    );
    expect(calls).toEqual([]);
  });

  it('keeps catalog inspection for a matching first-party package', async () => {
    const f = fixture();
    const calls = tools(f.source);
    const catalog: Catalog = {
      format: 1,
      signedAt: '2026-11-04T00:00:00Z',
      extensions: {
        [f.want.name]: {
          key: 'box',
          versions: {
            [f.want.version]: {
              buffcore: '>=0.8.0 <0.9.0',
              license: 'MIT',
              reviewedAt: '2026-11-04T00:00:00Z',
              integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
            },
          },
        },
      },
    };
    await expect(preflight(f.want, f.api, f.root, f.spec, catalog)).rejects.toThrow(/tests/);
    expect(calls.map((call) => call.tool)).toEqual(['npm', 'tar']);
  });
});
