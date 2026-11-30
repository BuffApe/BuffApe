import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { assertTransportKeys } from './test/snapshot-boundary-keys.ts';

const state = vi.hoisted(() => ({ root: '', throws: true, ran: false, commit: 'abcdef0' }));
const raw = 'FS1R_RAW_MARKER abcdefghi /home/private/tool.js\n    at fn (C:\\private\\tool.js:1:2)';
vi.mock('./project.ts', () => ({
  findRoot: () => state.root,
  loadEnv: () => ({ APE_ENV: 'development' }),
  developmentOnly: () => {},
  loadProduct: async () => ({ locales: ['en'] }),
}));
vi.mock('./commands/design/state.ts', () => ({ designState: async () => undefined }));
vi.mock('./commands/prototype/data.ts', () => ({ readModel: async () => ({}) }));
vi.mock('./commands/prototype/report.ts', async (original) => ({
  ...(await original<typeof import('./commands/prototype/report.ts')>()),
  snapshotsDir: (root: string) => join(root, 'prototype/snapshots'),
  newestReport: async () => undefined,
  requireCommitted: () => {},
  unsavedWork: () => false,
  shortCommit: () => state.commit,
}));
vi.mock('./commands/prototype/snapshot.ts', async (original) => ({
  ...(await original<typeof import('./commands/prototype/snapshot.ts')>()),
  takeSnapshot: async ({ scene }: { scene?: string | string[] }) => {
    state.ran = true;
    console.error(raw);
    if (state.throws) throw new Error(raw);
    const scenes =
      typeof scene === 'string' ? [{ key: scene, retried: true, screenshots: {} }] : [];
    return {
      scene,
      scenes,
      problems: [{ path: 'src/abc\u034fdefghi.tsx', line: 12, message: raw }],
    };
  },
}));
const { snapshot } = await import('./commands/prototype/snapshot-command.ts');

beforeEach(() => {
  state.commit = 'abcdef0';
  state.root = mkdtempSync(join(tmpdir(), 'fs1r-cli-'));
  execFileSync('git', ['init', '-q'], { cwd: state.root, windowsHide: true });
  mkdirSync(join(state.root, 'prototype'));
  writeFileSync(join(state.root, 'buffcore.config.ts'), 'export default {};');
  writeFileSync(
    join(state.root, 'prototype/scenes.ts'),
    "export default { scenes: [{ key: 'home', surface: 'app' }], flows: [] };",
  );
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      'commit',
      '--allow-empty',
      '-qm',
      'fixture',
    ],
    { cwd: state.root, windowsHide: true },
  );
  vi.stubEnv('FS1_CLI_SECRET', 'abcdefghi');
  vi.stubGlobal('fetch', async () => ({ status: 200 }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  rmSync(state.root, { recursive: true, force: true });
});

it.each(
  ['en', 'es'].flatMap((locale) =>
    [true, false].flatMap((json) => [true, false].map((throws) => ({ locale, json, throws }))),
  ),
)(
  'real CLI captures logs and $throws failure in $locale, JSON=$json',
  async ({ locale, json, throws }) => {
    vi.stubEnv('LC_ALL', locale);
    state.throws = throws;
    state.ran = false;
    const writes: string[] = [];
    const stdout: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      writes.push(String(chunk));
      stdout.push(String(chunk));
      return true;
    });
    for (const method of ['log', 'error', 'warn', 'info', 'debug', 'trace', 'dir'] as const)
      vi.spyOn(console, method).mockImplementation((...values: unknown[]) => {
        writes.push(values.join(' '));
      });
    await snapshot({ json });
    expect(state.ran).toBe(true);
    expect(process.exitCode).toBe(throws ? 2 : 1);
    const text = writes.join('');
    for (const marker of ['FS1R_RAW_MARKER', 'abcdefghi', '/home/private', 'C:', 'at fn'])
      expect(text).not.toContain(marker);
    if (json) {
      const body = JSON.parse(stdout.join(''));
      assertTransportKeys(throws ? 'cli.error' : 'cli.failed', body);
      expect(Object.keys(body).sort()).toEqual(
        (throws
          ? ['ok', 'error', 'diagnostics', 'problems', 'problemCount', 'output']
          : [
              'ok',
              'folder',
              'commit',
              'scene',
              'remade',
              'seconds',
              'screenshots',
              'diagnostics',
              'problems',
              'problemCount',
              'output',
            ]
        ).sort(),
      );
      expect(Object.keys(body.diagnostics).sort()).toEqual(['findings', 'sentence', 'total']);
      expect(body.diagnostics.findings).toEqual(
        throws
          ? []
          : [
              {
                path: 'src/[redacted].tsx',
                line: 12,
                message:
                  locale === 'es'
                    ? 'Este hallazgo tiene detalles que no se muestran aqu\u00ed.'
                    : 'This finding has details that are not shown here.',
              },
            ],
      );
    }
  },
);

it.each([
  { scene: 'abcdefghi', safe: '[redacted]' },
  { scene: '\uff41\uff42\uff43\uff44\uff45\uff46\uff47\uff48\uff49', safe: '[redacted]' },
  { scene: '{"abcdefghi":"public"}', safe: '{"[redacted]":"public"}' },
  { scene: '[123456]', safe: '[[redacted]]' },
])(
  'FS1 last failed snapshot metadata redacts scene and every free text field ($scene)',
  async ({ scene, safe }) => {
    vi.stubEnv('FS1_METADATA_NUMBER', '123456');
    state.throws = false;
    state.commit = scene;
    writeFileSync(
      join(state.root, 'prototype/scenes.ts'),
      `export default { scenes: [{ key: ${JSON.stringify(scene)}, surface: 'app' }], flows: [] };`,
    );
    const writes: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      writes.push(String(chunk));
      return true;
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await snapshot({ json: true, scene });
    const body = JSON.parse(writes.join(''));
    expect(process.exitCode).toBe(1);
    expect(body.scene).toBe(safe);
    expect(body.retried).toEqual([safe]);
    expect(body.commit).toBe(safe);
    expect(body.folder).toBe(`prototype/snapshots/${safe}`);
    expect(JSON.stringify(body)).not.toContain('abcdefghi');
    expect(JSON.stringify(body)).not.toContain('123456');
    expect(JSON.stringify(body)).not.toContain(scene);
  },
);
