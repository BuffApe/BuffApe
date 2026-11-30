// A catch-up (main merged into a change's branch) holds a protected path only when the staged result
// matches neither parent; the change's own merge into main, base mode and the floors are unchanged.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AgentLimits } from '@buffcore/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agentsHeld } from './commands/agents/index.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const here = dirname(fileURLToPath(import.meta.url));
const workspace = join(here, '..', '..', '..');
const template = join(here, '..', 'templates', 'product');
const list: AgentLimits = {
  hidden: ['.env'],
  protected: ['/package.json', '/.github/'],
  owners: ['@founder'],
};
const config = `export default ${JSON.stringify({ name: 'shop', buffcore: '0.6.0', platforms: ['web'], locales: ['en'], features: [], agents: list })};\n`;
const floors = (lines: number) =>
  `export default { test: { coverage: coverage({ lines: ${lines}, branches: 70, functions: 80, statements: 80 }) } };\n`;

describe('a catch-up holds a protected path only when the result matches neither parent', () => {
  let repo: string;
  const run = (...args: string[]) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  const git = (...args: string[]) => {
    const result = run(...args);
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  };
  const commit = (message: string) => {
    git('add', '-A');
    git('commit', '-qm', message);
  };
  const merge = (...refs: string[]) => {
    const { status, stdout, stderr } = run('merge', '--no-ff', '-m', 'merge fixture', ...refs);
    return { status, report: stdout + stderr };
  };
  /** Resolve a conflicted merge with these files, then ask `ape agents held` as the hook does. */
  const resolve = async (files: Record<string, string | null>) => {
    const said = vi.spyOn(console, 'log').mockImplementation(() => {});
    for (const [path, text] of Object.entries(files)) {
      if (text === null) git('rm', '-qf', path);
      else write(path, text);
    }
    git('add', '-A');
    process.exitCode = 0;
    await agentsHeld(undefined, repo);
    const status = process.exitCode as number;
    process.exitCode = 0;
    return { status, report: String(said.mock.lastCall?.[0]) };
  };
  const onMain = (change: () => void) => {
    git('switch', '-q', 'main');
    change();
  };
  const onChange = (change: () => void) => {
    git('switch', '-q', 'change');
    change();
  };

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'ape-agents-catch-up-'));
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'dev@example.test');
    git('config', 'user.name', 'Dev');
    git('config', 'commit.gpgSign', 'false');
    git('config', 'core.autocrlf', 'false');
    git('config', 'core.hooksPath', '.githooks');
    write('.gitignore', '/.githooks/\n');
    write('package.json', '{ "packageManager": "pnpm@9.15.4" }\n');
    write('pnpm-lock.yaml', '');
    write('buffcore.config.ts', config);
    write('.github/shared.txt', 'base\n');
    write('.github/workflows/ci.yml', 'base\n');
    write('plain.txt', 'plain\n');
    write('packages/db/vitest.config.ts', floors(80));
    commit('base');
    git('branch', 'change');
    const hook = readFileSync(join(template, '.githooks', 'pre-merge-commit'), 'utf8');
    const quoted = (path: string) => `'${path.replaceAll('\\', '/')}'`;
    const tsx = join(workspace, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const ape = [process.execPath, tsx, join(here, 'main.ts')].map(quoted).join(' ');
    mkdirSync(join(repo, '.githooks'), { recursive: true });
    const path = join(repo, '.githooks', 'pre-merge-commit');
    writeFileSync(path, hook.replace('pnpm exec ape', ape));
    chmodSync(path, 0o755);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = 0;
    rmSync(repo, { recursive: true, force: true });
  });

  it("(a) lets main's edit of a protected path through", () => {
    onMain(() => {
      write('.github/shared.txt', 'main edit\n');
      commit('main edits');
    });
    onChange(() => {
      write('feature.txt', 'feature\n');
      commit('feature');
    });
    const result = merge('main');
    expect(result.status).toBe(0);
    expect(result.report).toContain('nothing to hold');
  });

  it("(b) lets the branch's own protected edit through: it is judged at the merge into main", () => {
    onMain(() => {
      write('plain.txt', 'main moves\n');
      commit('main moves');
    });
    onChange(() => {
      write('.github/shared.txt', 'branch edit\n');
      commit('branch edits');
    });
    const result = merge('main');
    expect(result.status).toBe(0);
    expect(result.report).toContain('nothing to hold');
  });

  it("(b) still holds the change's own merge into main, with main moved or not", () => {
    onMain(() => {
      write('plain.txt', 'main moves\n');
      commit('main moves');
    });
    onChange(() => {
      write('.github/shared.txt', 'branch edit\n');
      commit('branch edits');
    });
    expect(merge('main').status).toBe(0); // the catch-up
    git('switch', '-q', 'main');
    const result = merge('change');
    expect(result.status).toBe(1);
    expect(result.report).toContain('  .github/shared.txt\n');
    expect(result.report).not.toContain('plain.txt');
  });

  it('(c) holds a hand resolution that matches neither parent, and lists only that path', async () => {
    onMain(() => {
      write('.github/shared.txt', 'main edit\n');
      write('.github/other.txt', 'main adds\n');
      commit('main edits');
    });
    onChange(() => {
      write('.github/shared.txt', 'branch edit\n');
      commit('branch edits');
    });
    expect(merge('main').report).toContain('CONFLICT');
    const result = await resolve({ '.github/shared.txt': 'both, by hand\n' });
    expect(result.status).toBe(1);
    expect(result.report).toContain('  .github/shared.txt\n');
    expect(result.report).not.toContain('.github/other.txt');
  });

  it.each([
    ["main's version", 'main edit\n'],
    ["the branch's own version", 'branch edit\n'],
  ])('(d) lets a conflict resolved to %s byte for byte through', async (_name, text) => {
    onMain(() => {
      write('.github/shared.txt', 'main edit\n');
      commit('main edits');
    });
    onChange(() => {
      write('.github/shared.txt', 'branch edit\n');
      commit('branch edits');
    });
    expect(merge('main').report).toContain('CONFLICT');
    const result = await resolve({ '.github/shared.txt': text });
    expect(result.status).toBe(0);
    expect(result.report).toContain('nothing to hold');
  });

  it('(d) holds a resolution that differs from a parent by one byte', async () => {
    onMain(() => {
      write('.github/shared.txt', 'main edit\n');
      commit('main edits');
    });
    onChange(() => {
      write('.github/shared.txt', 'branch edit\n');
      commit('branch edits');
    });
    expect(merge('main').report).toContain('CONFLICT');
    const result = await resolve({ '.github/shared.txt': 'main edit' });
    expect(result.status).toBe(1);
    expect(result.report).toContain('  .github/shared.txt\n');
  });

  it('(e) lets deletions, new paths and a subfolder through when they equal a parent', () => {
    onMain(() => {
      write('.github/from-main.txt', 'added by main\n');
      commit('main adds');
    });
    onChange(() => {
      git('rm', '-q', '.github/shared.txt');
      write('.github/from-branch.txt', 'added by branch\n');
      write('.github/workflows/ci.yml', 'branch ci\n');
      commit('branch deletes, adds and edits in a subfolder');
    });
    const result = merge('main');
    expect(result.status).toBe(0);
    expect(result.report).toContain('nothing to hold');
  });

  it('(e) lets a deletion resolved from a modify/delete conflict through: it is the branch own version', async () => {
    onMain(() => {
      write('.github/shared.txt', 'main edit\n');
      commit('main edits');
    });
    onChange(() => {
      git('rm', '-q', '.github/shared.txt');
      commit('branch deletes');
    });
    expect(merge('main').report).toContain('CONFLICT');
    const gone = await resolve({ '.github/shared.txt': null });
    expect(gone.status).toBe(0); // the result is the branch's own version: absent
    expect(gone.report).toContain('nothing to hold');
  });

  it('(e) holds a path both sides added with different content, resolved to a third text', async () => {
    onMain(() => {
      write('.github/new/deep.txt', 'main adds\n');
      commit('main adds');
    });
    onChange(() => {
      write('.github/new/deep.txt', 'branch adds\n');
      commit('branch adds');
    });
    expect(merge('main').report).toContain('CONFLICT');
    const result = await resolve({ '.github/new/deep.txt': 'neither\n' });
    expect(result.status).toBe(1);
    expect(result.report).toContain('  .github/new/deep.txt\n');
  });

  it('(f) holds the change merged into main when it edits a protected path', () => {
    onChange(() => {
      write('.github/shared.txt', 'branch edit\n');
      write('plain.txt', 'branch plain\n');
      commit('branch edits');
    });
    git('switch', '-q', 'main');
    const result = merge('change');
    expect(result.status).toBe(1);
    expect(result.report).toContain('  .github/shared.txt\n');
    expect(result.report).not.toContain('plain.txt');
  });

  it('(g) holds an octopus catch-up as today, when main is one of three parents', () => {
    onMain(() => {
      write('plain.txt', 'main moves\n');
      commit('main moves');
    });
    git('switch', '-q', '-c', 'extra', 'change');
    write('extra.txt', 'extra\n');
    commit('extra');
    onChange(() => {
      write('.github/shared.txt', 'branch edit\n');
      commit('branch edits');
    });
    const result = merge('main', 'extra');
    expect(result.status).toBe(1);
    expect(result.report).toContain('  .github/shared.txt\n');
  });

  it('(g) holds when the merge parents cannot be read', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    onChange(() => {
      write('.github/shared.txt', 'branch edit\n');
      commit('branch edits');
    });
    await expect(agentsHeld(undefined, repo)).rejects.toThrow(
      'Git did not provide its incoming heads',
    );
  });

  it('(h) base mode names the protected paths since base, catch-up or not', async () => {
    const said = vi.spyOn(console, 'log').mockImplementation(() => {});
    onMain(() => {
      write('plain.txt', 'main moves\n');
      commit('main moves');
    });
    onChange(() => {
      write('.github/shared.txt', 'branch edit\n');
      write('plain.txt', 'branch plain\n');
      write('feature.txt', 'feature\n');
      commit('branch edits');
    });
    git('merge', '-q', '--no-verify', '-X', 'ours', 'main', '-m', 'catch up');
    await agentsHeld('main', repo);
    expect(process.exitCode).toBe(1);
    expect(said.mock.lastCall?.[0]).toContain('  .github/shared.txt');
    expect(said.mock.lastCall?.[0]).not.toContain('plain.txt');
    expect(said.mock.lastCall?.[0]).not.toContain('feature.txt');
  });

  it('(h) a catch-up that lowers a coverage floor is held, and one that raises it is not', () => {
    onMain(() => {
      write('packages/db/vitest.config.ts', floors(75));
      commit('main lowers a floor');
    });
    onChange(() => {
      write('plain.txt', 'branch plain\n');
      commit('branch edits');
    });
    const lowered = merge('main');
    expect(lowered.status).toBe(1);
    expect(lowered.report).toContain('packages/db/vitest.config.ts: lines 80 → 75');
    git('merge', '--abort');
    git('switch', '-q', 'main');
    write('packages/db/vitest.config.ts', floors(85));
    commit('main raises a floor');
    git('switch', '-q', 'change');
    const raised = merge('main');
    expect(raised.status).toBe(0);
    expect(raised.report).toContain('nothing to hold');
  });

  it('(g) holds a --no-commit octopus run by hand as today: MERGE_HEAD names two heads', async () => {
    const said = vi.spyOn(console, 'log').mockImplementation(() => {});
    onMain(() => {
      write('.github/from-main.txt', 'added by main\n');
      commit('main adds');
    });
    git('switch', '-q', '-c', 'extra', 'change');
    write('extra.txt', 'extra\n');
    commit('extra');
    onChange(() => {
      write('.github/shared.txt', 'branch edit\n');
      commit('branch edits');
    });
    git('merge', '--no-commit', '--no-ff', 'main', 'extra');
    expect(git('rev-parse', 'MERGE_HEAD^{commit}')).toBeTruthy();
    expect(
      readFileSync(join(repo, '.git', 'MERGE_HEAD'), 'utf8')
        .trim()
        .split(/\s+/),
    ).toHaveLength(2);
    await agentsHeld(undefined, repo);
    expect(process.exitCode).toBe(1);
    const report = String(said.mock.lastCall?.[0]);
    // The old rule: the branch's own version differs from main's, so it is held; main's is not.
    expect(report).toContain('  .github/shared.txt\n');
    expect(report).not.toContain('from-main.txt');
  });

  it("(b) lets a --no-commit catch-up in a linked worktree through when it is the branch's version", async () => {
    const said = vi.spyOn(console, 'log').mockImplementation(() => {});
    onMain(() => {
      write('.github/shared.txt', 'main edit\n');
      commit('main edits');
    });
    git('switch', '-q', 'change');
    write('.github/shared.txt', 'branch edit\n');
    commit('branch edits');
    git('switch', '-q', 'main');
    const linked = `${repo}-linked`;
    try {
      git('worktree', 'add', '-q', linked, 'change');
      const inLinked = (...args: string[]) => {
        const result = spawnSync('git', args, { cwd: linked, encoding: 'utf8' });
        return { status: result.status, text: result.stdout + result.stderr };
      };
      expect(readFileSync(join(linked, '.git'), 'utf8')).toMatch(/^gitdir:/);
      expect(inLinked('merge', '--no-commit', '--no-ff', 'main').text).toContain('CONFLICT');
      writeFileSync(join(linked, '.github', 'shared.txt'), 'branch edit\n');
      inLinked('add', '-A');
      process.exitCode = 0;
      await agentsHeld(undefined, linked);
      expect(process.exitCode).toBe(0);
      expect(said.mock.lastCall?.[0]).toContain('nothing to hold');
      // A resolution matching neither parent is still held there.
      writeFileSync(join(linked, '.github', 'shared.txt'), 'neither\n');
      inLinked('add', '-A');
      await agentsHeld(undefined, linked);
      expect(process.exitCode).toBe(1);
      expect(String(said.mock.lastCall?.[0])).toContain('  .github/shared.txt\n');
    } finally {
      process.exitCode = 0;
      rmSync(linked, { recursive: true, force: true });
    }
  });
});
