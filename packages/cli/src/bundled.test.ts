import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bundledPath, runningCli } from './bundled.ts';
import { create } from './commands/create.ts';

// `ape create` reads the skills through `bundledPath`; a test can make them go missing.
const lookup = vi.hoisted(() => ({ missing: false }));
vi.mock('./bundled.ts', async (actual) => {
  const real = await actual<typeof import('./bundled.ts')>();
  return {
    ...real,
    bundledPath: (...args: Parameters<typeof real.bundledPath>) =>
      lookup.missing ? null : real.bundledPath(...args),
  };
});

const dirs: string[] = [];
afterEach(() => {
  lookup.missing = false;
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A folder holding these files (and any folders they sit in). */
function folder(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'ape-bundled-'));
  dirs.push(root);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}

describe('a bundled file', () => {
  it("is the package's copy when the CLI is installed", () => {
    const root = folder({
      'node_modules/@buffcore/cli/CHANGELOG.md': '',
      'node_modules/@buffcore/cli/skills/ape-x/SKILL.md': '',
    });
    const cli = join(root, 'node_modules', '@buffcore', 'cli');
    expect(bundledPath(cli, 'CHANGELOG.md')).toBe(join(cli, 'CHANGELOG.md'));
    expect(bundledPath(cli, 'skills')).toBe(join(cli, 'skills'));
  });

  it("is the checkout's source in a BuffCore checkout, never a copy an earlier build left", () => {
    const root = folder({
      'CHANGELOG.md': '',
      '.claude/skills/ape-x/SKILL.md': '',
      'packages/cli/CHANGELOG.md': 'stale',
      'packages/cli/skills/ape-x/SKILL.md': 'stale',
    });
    const cli = join(root, 'packages', 'cli');
    expect(bundledPath(cli, 'CHANGELOG.md')).toBe(join(root, 'CHANGELOG.md'));
    expect(bundledPath(cli, 'skills')).toBe(join(root, '.claude', 'skills'));
  });

  it('is null when it is missing', () => {
    expect(bundledPath(folder({}), 'skills')).toBeNull();
    expect(bundledPath(join(folder({}), 'packages', 'cli'), 'CHANGELOG.md')).toBeNull();
  });

  it('is found for the CLI that runs: here, the checkout, so its skills and changelog', () => {
    const cli = join(dirname(fileURLToPath(import.meta.url)), '..');
    expect(runningCli()).toBe(cli);
    expect(bundledPath(cli, 'skills')).toBe(join(cli, '..', '..', '.claude', 'skills'));
    expect(() => runningCli(tmpdir().slice(0, 3))).toThrow(/No package.json/);
  });
});

describe('ape create', () => {
  const quiet = () => vi.spyOn(console, 'log').mockImplementation(() => {});

  it("gives the product BuffCore's skills, but not ape-release", async () => {
    quiet();
    const target = folder({});
    vi.spyOn(process, 'cwd').mockReturnValue(target);
    await create('demo', { here: true });
    const skills = readdirSync(join(target, '.claude', 'skills'));
    expect(skills).toContain('ape-add-module');
    expect(skills).not.toContain('ape-release');
  }, 30_000);

  it("lists the skills in a new product's AGENTS.md, and adds the list to one that already exists", async () => {
    const log = quiet();
    const fresh = folder({});
    vi.spyOn(process, 'cwd').mockReturnValue(fresh);
    await create('demo', { here: true });
    expect(readFileSync(join(fresh, 'AGENTS.md'), 'utf8')).toContain(
      '(`.claude/skills/ape-add-module/SKILL.md`)',
    );

    const kept = folder({ 'AGENTS.md': '# Our rules\n\nKeep them.\n' });
    vi.spyOn(process, 'cwd').mockReturnValue(kept);
    await create('demo', { here: true });
    const text = readFileSync(join(kept, 'AGENTS.md'), 'utf8');
    expect(text.startsWith('# Our rules\n\nKeep them.\n\n<!-- ape:skills -->')).toBe(true);
    expect(text).toContain('(`.claude/skills/ape-add-module/SKILL.md`)');
    expect(log.mock.calls.flat().join('\n')).toContain(
      'Added the skills list to the existing AGENTS.md',
    );
  }, 30_000);

  it('fails, writing nothing, when the skills did not come with the CLI', async () => {
    quiet();
    lookup.missing = true;
    const target = folder({});
    vi.spyOn(process, 'cwd').mockReturnValue(target);
    await expect(create('demo', { here: true })).rejects.toThrow(
      /agent skills did not come with this @buffcore\/cli, so nothing was created/,
    );
    expect(readdirSync(target)).toEqual([]);
    expect(existsSync(join(target, '.claude'))).toBe(false);
  });
});
