import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineExtension } from '@buffcore/server';
import { Command } from 'commander';
import { afterAll, expect, it, vi } from 'vitest';
import { compatibilityProblems, compatible } from './commands/compatible.ts';
import { dataManifest, manifestData } from './commands/compatible-data.ts';
import { extractManifest } from './commands/compatible-manifest.ts';
import { add } from './commands/extension/add.ts';
import { readEditConfig } from './commands/extension/config-text.ts';
import { generated } from './commands/extension/generate.ts';
import { extensionGrants } from './commands/extension/grant-check.ts';
import { addExtensionCommands } from './commands/extension/index.ts';
import { remove } from './commands/extension/remove.ts';
import type { Steps } from './commands/extension/steps.ts';
import { inventory } from './commands/inventory.ts';
import { usageAnswer } from './commands/usage.ts';
import { readLog } from './usage-log.ts';

vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  loadEnv: () => ({ APE_ENV: 'development' }),
}));
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const work = mkdtempSync(join(tmpdir(), 'ape-extension-uploads-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));
const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

const box = { key: 'box', description: 'Keeps boxes.' };
const name = '@test/box';
const uploads = ['attachment'];
const base = {
  name: 'demo',
  buffcore: '0.8.0',
  platforms: ['web'],
  locales: ['en'],
  features: [],
} as const;

function fixture(label: string, uploads: unknown, prior = false) {
  const root = join(work, label);
  const dir = join(root, 'extensions', 'box');
  const config = join(root, 'buffcore.config.ts');
  const list = join(root, 'src', 'extensions.gen.ts');
  const before = `export default { name: 'demo', buffcore: '0.8.0', platforms: ['web'], locales: ['en'], features: [],${
    prior ? ` extensions: { box: { package: '${name}', reads: [], hosts: [] } },` : ''
  } };\n`;
  write(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - extensions/*\n');
  write(join(root, 'package.json'), '{"type":"module"}');
  write(config, before);
  write(
    join(root, 'src', 'app.ts'),
    "import product from '../buffcore.config.ts'; export default { product, modules: [] };\n",
  );
  write(
    join(dir, 'package.json'),
    JSON.stringify({
      name,
      type: 'module',
      exports: './index.js',
      scripts: { test: 'vitest run' },
    }),
  );
  write(
    join(dir, 'index.js'),
    `export default ${JSON.stringify({ ...box, scope: 'app', extension: { reads: [], hosts: [], uploads } })};\n`,
  );
  write(join(dir, 'index.test.js'), "throw new Error('Compatibility must not run tests');\n");
  return { root, dir, config, list, before };
}

function terminal(approve: (lines: string[]) => boolean) {
  const lines: string[] = [];
  const steps: Steps = {
    install: vi.fn(),
    migrate: vi.fn(),
    ask: async () => approve(lines),
    tables: async () => ({ held: [], reverted: [] }),
    log: (line) => void lines.push(line),
    refuseWhileDev: vi.fn(),
    interactive: true,
  };
  return steps;
}

it('shows keeps-files before approval, grants the requested kinds and removes them with the extension', async () => {
  const { root, dir, config, list } = fixture('keep', uploads);
  const steps = terminal((lines) => {
    expect(lines).toContain('  keeps files: attachment');
    expect(readFileSync(config, 'utf8')).not.toContain('uploads:');
    return true;
  });
  await add(dir, { migrate: false }, steps, root);
  const { grants } = await readEditConfig(root);
  expect(grants.box).toEqual({ package: name, reads: [], hosts: [], uploads });
  expect(readFileSync(list, 'utf8')).toBe(generated(grants, {}).api);
  expect(generated(grants, {})).toEqual(generated({ box: { package: name } }, {}));
  await remove('box', { migrate: false }, steps, root);
  expect((await readEditConfig(root)).grants).toEqual({});
  expect(readFileSync(config, 'utf8')).not.toContain('uploads:');
  expect(readFileSync(list, 'utf8')).toBe(generated({}, {}).api);
});

it('keeps an existing grant when a person declines the new upload request', async () => {
  const { root, dir, config, before, list } = fixture('decline', uploads, true);
  const steps = terminal((lines) => {
    expect(lines).toContain('  keeps files: attachment');
    return false;
  });
  await add(dir, { migrate: false }, steps, root);
  expect(readFileSync(config, 'utf8')).toBe(before);
  expect(existsSync(list)).toBe(false);
});

it('grants the shown kinds even if the package changes its declaration during the prompt', async () => {
  const { root, dir } = fixture('changed', uploads);
  const steps = terminal(() => true);
  steps.ask = async () => {
    const { default: loaded } = await import(pathToFileURL(join(dir, 'index.js')).href);
    loaded.extension.uploads.push('image');
    return true;
  };
  await add(dir, { migrate: false }, steps, root);
  expect((await readEditConfig(root)).grants.box?.uploads).toEqual(uploads);
});

it('reports a missing upload grant in compatibility and allows an approved re-grant through ape add', async () => {
  const { root, dir } = fixture('regrant', uploads, true);
  expect(compatibilityProblems(await compatible(dir, root))).toEqual([
    expect.stringContaining("it keeps files of kind attachment, which its grant doesn't give"),
  ]);
  await add(
    dir,
    { migrate: false },
    terminal(() => true),
    root,
  );
  expect((await readEditConfig(root)).grants.box?.uploads).toEqual(uploads);
});

it('refuses a malformed upload ask before granting anything', async () => {
  const { root, dir, config, before } = fixture('malformed', 'attachment');
  const steps = terminal(() => {
    throw new Error('Approval should not run');
  });
  await expect(add(dir, { migrate: false }, steps, root)).rejects.toThrow(/contract:/);
  expect(readFileSync(config, 'utf8')).toBe(before);
  expect(steps.install).not.toHaveBeenCalled();
});

it('carries upload kinds across the compatibility pipe and inventory without changing old manifests', () => {
  const manifest = defineExtension({ ...box, uploads });
  const data = manifestData.parse(extractManifest(manifest));
  expect(dataManifest(data).extension).toEqual({ reads: [], hosts: [], uploads });
  expect(
    manifestData.safeParse({ ...data, extension: { ...data.extension, uploads: ['#'] } }).success,
  ).toBe(false);
  const modules = [manifest, defineExtension({ key: 'old', description: 'An old extension.' })];
  const product = {
    ...base,
    extensions: { box: { package: name, uploads }, old: { package: '@test/old' } },
  };
  const listed = inventory({ product, modules });
  expect(listed.problem).toBeNull();
  expect(listed.modules.map((module) => module.extension)).toEqual([
    { reads: [], hosts: [], uploads },
    { reads: [], hosts: [] },
  ]);
  expect(manifestData.parse(extractManifest(modules[1] as typeof manifest)).extension).toEqual({
    reads: [],
    hosts: [],
  });
});

it('registers extensions check with the JSON option', () => {
  const program = new Command();
  addExtensionCommands(program);
  const command = program.commands.find((command) => command.name() === 'extensions')?.commands[0];
  expect(command?.name()).toBe('check');
  expect(command?.options.map((o) => o.flags)).toEqual(['--json']);
});

it('checks installed upload grants against the declarations without inspecting unrelated tests', async () => {
  const missing = fixture('missing-grant', uploads, true);
  const current = fixture('approved-grant', uploads, true);
  for (const { root } of [missing, current]) {
    write(
      join(root, 'src', 'app.ts'),
      `
import product from '../buffcore.config.ts';
import box from '../extensions/box/index.js';
export default { product, modules: [{ key: 'ordinary', description: 'A module with no test files here.' }, box] };
`,
    );
  }
  write(current.config, current.before.replace('hosts: []', "hosts: [], uploads: ['attachment']"));
  expect(await extensionGrants(missing.root)).toEqual({
    ok: false,
    problem: expect.stringContaining(
      "it keeps files of kind attachment, which its grant doesn't give",
    ),
  });
  expect(await extensionGrants(current.root)).toEqual({
    ok: true,
    extensions: [{ key: 'box', package: name, reads: [], hosts: [], uploads, added: false }],
  });
});

it.each(['on', 'off'] as const)(
  'records extension_added by name only while sharing is %s',
  async (answer) => {
    const home = mkdtempSync(join(tmpdir(), 'ape-extension-usage-'));
    vi.stubEnv('APE_CONFIG_HOME', home);
    vi.stubEnv('APE_COMMUNITY_URL', 'http://127.0.0.1:9');
    for (const key of ['CI', 'DO_NOT_TRACK', 'APE_USAGE', 'APE_SURFACE']) vi.stubEnv(key, '');
    try {
      usageAnswer(answer, { home, print: () => {} });
      const { root, dir } = fixture(`usage-${answer}`, []);
      await add(
        dir,
        { migrate: false },
        terminal(() => true),
        root,
      );
      // A package outside the public library is told only as `custom`.
      expect(readLog(home).map((entry) => [entry.name, entry.props])).toEqual(
        answer === 'on' ? [['extension_added', { surface: 'terminal', name: 'custom' }]] : [],
      );
    } finally {
      vi.unstubAllEnvs();
      rmSync(home, { recursive: true, force: true });
    }
  },
);
