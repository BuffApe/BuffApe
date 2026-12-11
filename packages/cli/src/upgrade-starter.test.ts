import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runUpgrade, shellSteps, type UpgradeSteps, upgrade } from './commands/upgrade.ts';
import { newScripts, OLD_SCRIPTS, OLD_TURBO } from './commands/upgrade-starter.ts';

vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawnSync: vi.fn(() => ({ status: 0 })),
}));

// A temporary product with the starter's files as an earlier release wrote them; the steps that
// would install, migrate or test are stubs.

const template = fileURLToPath(new URL('../templates/product/', import.meta.url));
const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const packageJson = (scripts: Record<string, string>) =>
  `${JSON.stringify(
    {
      name: 'demo',
      private: true,
      scripts: { test: 'turbo run test --concurrency=2', ...scripts, ape: 'ape' },
      devDependencies: { '@buffcore/cli': '0.4.0' },
    },
    null,
    2,
  )}\n`;

const OLD_PACKAGE = packageJson({ lint: OLD_SCRIPTS.lint, verify: OLD_SCRIPTS.verify });
const OLD_TURBO_TEXT = `${JSON.stringify(OLD_TURBO, null, 2)}\n`;

const change = (id: string, doneWhen: string, doneIn?: string) =>
  `---\nid: ${id}\ntitle: A change\nmilestone: M1\ntype: feature\ntouches:\n  modules: []\n  screens: []\n  tables: []\n  services: []\n${doneIn ? `doneIn: ${doneIn}\n` : ''}doneWhen:\n  - ${doneWhen}\n---\n\nWords.\n`;

function product(extra: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'ape-upgrade-starter-'));
  dirs.push(root);
  const files: Record<string, string> = {
    'package.json': OLD_PACKAGE,
    'turbo.json': OLD_TURBO_TEXT,
    'buffcore.config.ts': "export default { name: 'demo', buffcore: '0.4.0' };\n",
    ...extra,
  };
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}

const steps: UpgradeSteps = {
  refuseWhileDev() {},
  install() {},
  restore: () => true,
  notes: () => 'The notes.',
  servicesUp: async () => null,
  migrate: () => true,
  test: () => true,
};

function printed() {
  const lines: string[] = [];
  const add = (...args: unknown[]) => void lines.push(args.join(' '));
  vi.spyOn(console, 'log').mockImplementation(add);
  vi.spyOn(console, 'error').mockImplementation(add);
  return () => lines.join('\n');
}

const read = (root: string, file: string) => readFileSync(join(root, file), 'utf8');

describe('ape upgrade: the starter files', () => {
  it("brings the earlier starter's scripts and turbo.json up to date, keeping the rest", async () => {
    const root = product();
    const output = printed();
    expect(await runUpgrade(root, '0.6.0', steps)).toBe(true);
    const pkg = JSON.parse(read(root, 'package.json'));
    expect(pkg.scripts).toEqual({
      test: 'turbo run test --concurrency=2',
      ...(await newScripts()),
      ape: 'ape',
    });
    expect(Object.keys(pkg.scripts)).toEqual(['test', 'lint', 'check', 'verify', 'ape']);
    expect(pkg.devDependencies['@buffcore/cli']).toBe('0.6.0');
    expect(read(root, 'turbo.json')).toBe(read(template, 'turbo.json'));
    expect(output()).toMatch(/Set BuffCore 0\.6\.0 in package\.json, buffcore\.config\.ts\.\n/);
    expect(output()).toMatch(/Set the new check, verify and lint scripts/);
    expect(output()).toMatch(/Replaced turbo\.json/);
  });

  it('matches what the starter holds now', async () => {
    const scripts = JSON.parse(read(template, 'package.json')).scripts;
    expect(await newScripts()).toEqual({
      check: scripts.check,
      verify: scripts.verify,
      lint: scripts.lint,
    });
    expect(scripts.lint).not.toBe(OLD_SCRIPTS.lint);
  });

  it('leaves edited scripts and an edited turbo.json alone, and says the notes tell what to change', async () => {
    const edited = packageJson({
      lint: `${OLD_SCRIPTS.lint} && my-check`,
      verify: OLD_SCRIPTS.verify,
    });
    const turbo = OLD_TURBO_TEXT.replace('"LANG"', '"LANG", "TZ"');
    const root = product({ 'package.json': edited, 'turbo.json': turbo });
    const output = printed();
    expect(await runUpgrade(root, '0.6.0', steps)).toBe(true);
    expect(read(root, 'package.json')).toBe(edited.replace('"0.4.0"', '"0.6.0"'));
    expect(read(root, 'turbo.json')).toBe(turbo);
    expect(output()).toMatch(/Kept your own lint and verify scripts.*upgrade notes/);
    expect(output()).toMatch(/Kept your own turbo\.json.*upgrade notes/);
    expect(output()).toMatch(/The notes\./);
  });

  it('an old turbo.json formatted differently is still the old one', async () => {
    const root = product({ 'turbo.json': JSON.stringify(OLD_TURBO) });
    printed();
    await runUpgrade(root, '0.6.0', steps);
    expect(read(root, 'turbo.json')).toBe(read(template, 'turbo.json'));
  });

  it('names only the files whose BuffCore version changed', async () => {
    const root = product({
      'package.json': OLD_PACKAGE.replace('"0.4.0"', '"0.6.0"'),
      'buffcore.config.ts': "export default { name: 'demo', buffcore: '0.6.0' };\n",
    });
    const output = printed();
    await runUpgrade(root, '0.6.0', steps);
    expect(output()).not.toMatch(/Set BuffCore/);
    expect(output()).toMatch(/Already on BuffCore 0\.6\.0\.\n/);
    expect(output()).toMatch(/Set the new check, verify and lint scripts/);
  });

  it('a failed install puts the starter files back too', async () => {
    const root = product();
    printed();
    const failing = {
      ...steps,
      install() {
        throw new Error('pnpm install failed');
      },
    };
    await expect(runUpgrade(root, '0.6.0', failing)).rejects.toThrow(/pnpm install failed/);
    expect(read(root, 'package.json')).toBe(OLD_PACKAGE);
    expect(read(root, 'turbo.json')).toBe(OLD_TURBO_TEXT);
  });
});

describe('ape upgrade: open change files', () => {
  it('lists the open ones whose doneWhen says pnpm verify, and edits none', async () => {
    const files = {
      'plan/changes/C-001-open.md': change('C-001', 'pnpm verify'),
      'plan/changes/C-002-done.md': change('C-002', 'pnpm verify', 'abc1234'),
      'plan/changes/C-003-quick.md': change('C-003', 'pnpm check'),
    };
    const root = product(files);
    const output = printed();
    await runUpgrade(root, '0.6.0', steps);
    expect(output()).toMatch(
      /pnpm verify[^\n]*\n {2}plan\/changes\/C-001-open\.md\npnpm check is the quick check/,
    );
    expect(output()).not.toMatch(/C-002|C-003/);
    for (const [file, text] of Object.entries(files)) expect(read(root, file)).toBe(text);
  });

  it('says nothing when no open change says pnpm verify', async () => {
    const root = product({ 'plan/changes/C-003-quick.md': change('C-003', 'pnpm check') });
    const output = printed();
    await runUpgrade(root, '0.6.0', steps);
    expect(output()).not.toMatch(/Open changes/);
  });
});

// An earlier release's `ape upgrade` installs this one, then runs its `--notes-from`.
describe('ape upgrade --notes-from: the starter files after an older ape upgrade', () => {
  const NOTES = `# Changelog

## v0.6.0 (in progress)

### Upgrade notes

**Routes**

1. A route needs a name.

## v0.4.0 (2026-10-13)
`;
  const notesProduct = (extra: Record<string, string> = {}) =>
    product({
      'node_modules/@buffcore/cli/CHANGELOG.md': NOTES,
      'plan/changes/C-001-open.md': change('C-001', 'pnpm verify'),
      ...extra,
    });
  const count = (text: string, part: string) => text.split(part).length - 1;

  it('brings the unedited files up to date and prints the lines, the notes and the open list once', async () => {
    const root = notesProduct();
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const output = printed();
    await upgrade({ to: '0.6.0', notesFrom: '0.4.0' });
    expect(JSON.parse(read(root, 'package.json')).scripts).toMatchObject(await newScripts());
    expect(read(root, 'turbo.json')).toBe(read(template, 'turbo.json'));
    const text = output();
    expect(count(text, 'Set the new check, verify and lint scripts')).toBe(1);
    expect(count(text, 'Replaced turbo.json')).toBe(1);
    expect(count(text, 'A route needs a name')).toBe(1);
    expect(count(text, 'plan/changes/C-001-open.md')).toBe(1);
    expect(text.indexOf('Replaced turbo.json')).toBeLessThan(text.indexOf('A route needs a name'));
    expect(text.indexOf('A route needs a name')).toBeLessThan(text.indexOf('C-001-open'));
  });

  it('leaves edited files byte-identical, and says so', async () => {
    const edited = packageJson({ lint: 'biome check .', verify: OLD_SCRIPTS.verify });
    const turbo = OLD_TURBO_TEXT.replace('"LANG"', '"LANG", "TZ"');
    const root = notesProduct({ 'package.json': edited, 'turbo.json': turbo });
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const output = printed();
    await upgrade({ to: '0.6.0', notesFrom: '0.4.0' });
    expect(read(root, 'package.json')).toBe(edited);
    expect(read(root, 'turbo.json')).toBe(turbo);
    expect(output()).toMatch(/Kept your own lint and verify scripts/);
    expect(output()).toMatch(/Kept your own turbo\.json/);
  });

  it("only prints the notes when this release's own ape upgrade asks, as it did the rest", async () => {
    vi.mocked(spawnSync).mockClear();
    shellSteps.notes('/product', '0.4.0', '0.6.0');
    const options = vi.mocked(spawnSync).mock.calls[0]?.[1] as { env?: NodeJS.ProcessEnv };
    expect(options.env?.APE_UPGRADE_NOTES_ONLY).toBe('1');

    const root = notesProduct();
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    vi.stubEnv('APE_UPGRADE_NOTES_ONLY', '1');
    const output = printed();
    await upgrade({ to: '0.6.0', notesFrom: '0.4.0' });
    expect(read(root, 'package.json')).toBe(OLD_PACKAGE);
    expect(read(root, 'turbo.json')).toBe(OLD_TURBO_TEXT);
    expect(output()).toMatch(/A route needs a name/);
    expect(output()).not.toMatch(/turbo\.json|C-001/);
  });
});
