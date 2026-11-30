import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { addChangeCommand, changeResult, type ManifestView } from './commands/change.ts';
import {
  branchChange,
  defaultRange,
  mergedTrailerResult,
  mergeSource,
  trailerResult,
} from './commands/change-trailers.ts';

const at = vi.hoisted(() => ({ root: '' }));
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => at.root,
}));
const dir = mkdtempSync(join(tmpdir(), 'ape-trailers-'));
const hook = join(
  dirname(fileURLToPath(import.meta.url)),
  '../templates/product/.githooks/commit-msg',
);
afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(() => {
  vi.stubEnv('CI', '');
  vi.stubEnv('GITHUB_HEAD_REF', '');
  vi.stubEnv('GITHUB_REF_NAME', '');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = 0;
});

function repo(branch = 'change/C-012-inbox') {
  const root = mkdtempSync(join(dir, 'git-'));
  const git = (...args: string[]) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  for (const args of [
    ['init', '-q', '-b', 'main'],
    ['config', 'user.name', 'Dev'],
    ['config', 'user.email', 'dev@example.test'],
    ['commit', '-q', '--allow-empty', '-m', 'start'],
    ['update-ref', 'refs/remotes/origin/main', 'HEAD'],
    ['switch', '-q', '-c', branch],
  ]) {
    expect(git(...args).status).toBe(0);
  }
  return { root, git };
}

const valid = 'feat: inbox\n\nChange: C-012\nTask: add the inbox';
describe('the trailer rule over a range', () => {
  it.each([
    ['feat: inbox', false],
    ['feat: inbox\n\nChange: C-013\nTask: add the inbox', false],
    ['feat: inbox\n\nChange: C-012', false],
    [valid, true],
    ['feat: inbox\n\nChange: C-012\nTask:  ', false],
    ['feat: inbox\n\nChange: C-012\nTask:\tadd the inbox', true],
    ['feat: inbox\n\nchange: C-012\ntask: add the inbox', false],
    [`${valid}\n\nThis is body text, not trailers.`, false],
  ])('matches the commit-msg hook: %s', (message, expected) => {
    const { root, git } = repo();
    mkdirSync(join(root, '.githooks'));
    copyFileSync(hook, join(root, '.githooks/commit-msg'));
    chmodSync(join(root, '.githooks/commit-msg'), 0o755);
    git('config', 'core.hooksPath', '.githooks');
    const accepted = git('commit', '-q', '--allow-empty', '-m', message as string).status === 0;
    expect(accepted).toBe(expected);
    if (!accepted)
      expect(
        git('commit', '--no-verify', '-q', '--allow-empty', '-m', message as string).status,
      ).toBe(0);
    const result = trailerResult(root, 'origin/main..HEAD', 'C-012');
    expect(result.ok).toBe(accepted);
    if (!accepted)
      expect(result.problems).toEqual([
        {
          commit: git('rev-parse', 'HEAD').stdout.trim(),
          message: expect.stringContaining('Change: C-012'),
        },
      ]);
  });

  it('checks every non-merge commit, ignoring merge messages', () => {
    const { root, git } = repo();
    git('commit', '-q', '--allow-empty', '-m', valid);
    git('switch', '-q', '-c', 'side', 'origin/main');
    git('commit', '-q', '--allow-empty', '-m', valid.replace('add the inbox', 'build the side'));
    git('switch', '-q', 'change/C-012-inbox');
    git('merge', '--no-ff', 'side', '-m', 'merge without trailers');
    expect(trailerResult(root, 'origin/main..HEAD', 'C-012').ok).toBe(true);
    git('commit', '-q', '--allow-empty', '-m', 'skipped hook');
    git('commit', '-q', '--allow-empty', '-m', valid);
    expect(trailerResult(root, 'origin/main..HEAD', 'C-012').problems).toHaveLength(1);
  });

  it('fails closed for an unavailable range and refuses git options', () => {
    const { root } = repo();
    expect(() => trailerResult(root, 'missing..HEAD')).toThrow(/Could not run git/);
    expect(() => trailerResult(root, '--all')).toThrow(/Invalid commit range/);
  });

  it('walks only first-parent change merges, allowing main and other branches without trailers', () => {
    const { root, git } = repo('spike');
    git('commit', '-q', '--allow-empty', '-m', 'untrailed spike');
    git('switch', '-q', 'main');
    git('commit', '-q', '--allow-empty', '-m', 'docs: plan');
    git('merge', '-q', '--no-ff', 'spike');
    expect(mergedTrailerResult(root, 'origin/main..main').ok).toBe(true);
    git('switch', '-q', '-c', 'change/C-012-inbox');
    git('commit', '-q', '--allow-empty', '-m', 'skipped hooks');
    const missing = git('rev-parse', 'HEAD').stdout.trim();
    git('commit', '-q', '--allow-empty', '-m', valid);
    git('switch', '-q', 'main');
    git('merge', '-q', '--no-ff', 'change/C-012-inbox');
    git('branch', '-d', 'change/C-012-inbox');
    expect(mergedTrailerResult(root, 'origin/main..main').problems).toEqual([
      { commit: missing, message: expect.stringContaining('Change: C-012') },
    ]);
    const deployed = git('rev-parse', 'HEAD').stdout.trim();
    git('commit', '-q', '--allow-empty', '-m', 'docs: plan another change');
    expect(mergedTrailerResult(root, `${deployed}..main`).ok).toBe(true);
  });

  it('reads the merged branch before the last "into", whatever the title holds', () => {
    expect(
      mergeSource(
        "Merge pull request 'Move inbox into settings' (#5) from change/C-012-inbox into main",
      ),
    ).toContain('change/C-012-inbox');
    expect(mergeSource("Merge branch 'main' into change/C-012-inbox")).not.toContain('change/');
  });

  it('reads the merged branch before the last "into", whatever the title holds', () => {
    const pr =
      "Merge pull request 'Move inbox into settings' (#5) from change/C-012-inbox into main";
    expect(mergeSource(pr)).toContain('change/C-012-inbox');
    expect(mergeSource("Merge branch 'main' into change/C-012-inbox")).not.toContain('change/');
  });

  it('ignores main merged into a change branch when main later fast-forwards to it', () => {
    const { root, git } = repo();
    expect(git('commit', '-q', '--allow-empty', '-m', valid).status).toBe(0);
    expect(git('switch', '-q', 'main').status).toBe(0);
    expect(git('commit', '-q', '--allow-empty', '-m', 'docs: plan without trailers').status).toBe(
      0,
    );
    expect(git('switch', '-q', 'change/C-012-inbox').status).toBe(0);
    expect(
      git('merge', '-q', '--no-ff', 'main', '-m', "Merge branch 'main' into change/C-012-inbox")
        .status,
    ).toBe(0);
    expect(git('switch', '-q', 'main').status).toBe(0);
    expect(git('merge', '-q', '--ff-only', 'change/C-012-inbox').status).toBe(0);
    expect(mergedTrailerResult(root, 'origin/main..main')).toMatchObject({
      ok: true,
      problems: [],
    });
  });
});

const manifest: ManifestView = {
  modules: [],
  screens: { app: [], admin: [] },
  services: { processes: [] },
};
describe('the range when none is given', () => {
  async function trailers(root: string) {
    at.root = root;
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const program = new Command('ape').exitOverride();
    addChangeCommand(program);
    await program.parseAsync(['change', 'trailers', '--json'], { from: 'user' });
    return JSON.parse(String(out.mock.calls.at(-1)?.[0]));
  }

  it('checks since origin/main when the product has one', async () => {
    const { root, git } = repo();
    git('commit', '-q', '--allow-empty', '-m', valid);
    expect(defaultRange(root)).toBe('origin/main..HEAD');
    expect(await trailers(root)).toMatchObject({ ok: true, range: 'origin/main..HEAD' });
  });

  it('checks since main in a product without a remote', async () => {
    const { root, git } = repo();
    git('update-ref', '-d', 'refs/remotes/origin/main');
    git('commit', '-q', '--allow-empty', '-m', valid);
    git('commit', '-q', '--allow-empty', '-m', 'no trailers');
    expect(defaultRange(root)).toBe('main..HEAD');
    const result = await trailers(root);
    expect(result).toMatchObject({ ok: false, range: 'main..HEAD' });
    expect(result.problems).toHaveLength(1);
    expect(process.exitCode).toBe(1);
  });

  it('says plainly when there is no main to compare with', async () => {
    const { root, git } = repo();
    git('update-ref', '-d', 'refs/remotes/origin/main');
    git('branch', '-q', '-D', 'main');
    expect(() => defaultRange(root)).toThrow('neither origin/main nor main exists');
    expect((await trailers(root)).error).toMatch(/Name a range/);
    expect(process.exitCode).toBe(2);
  });
});

describe('branch-aware change checks', () => {
  it.each(['GITHUB_HEAD_REF', 'GITHUB_REF_NAME'])(
    'finds a detached change branch through %s and still rejects missing trailers',
    async (variable) => {
      const { root, git } = repo();
      at.root = root;
      git('commit', '-q', '--allow-empty', '-m', 'skipped hooks');
      git('checkout', '--detach', '-q');
      vi.stubEnv('CI', 'true');
      vi.stubEnv(variable, 'change/C-012-inbox');
      if (variable === 'GITHUB_HEAD_REF') vi.stubEnv('GITHUB_REF_NAME', '123/merge');
      expect(branchChange(root)).toBe('C-012');
      const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      const program = new Command('ape').exitOverride();
      addChangeCommand(program);
      await program.parseAsync(['change', 'trailers', '--json'], { from: 'user' });
      expect(process.exitCode).toBe(1);
      expect(JSON.parse(String(out.mock.calls[0]?.[0])).problems).toHaveLength(1);
    },
  );

  it('refuses detached CI with no branch metadata as exit 2 for both commands', async () => {
    const { root, git } = repo();
    at.root = root;
    git('checkout', '--detach', '-q');
    vi.stubEnv('CI', 'true');
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const program = new Command('ape').exitOverride();
    addChangeCommand(program);
    for (const args of [
      ['change', 'trailers', '--json'],
      ['change', '--check', '--json'],
    ]) {
      await program.parseAsync(args, { from: 'user' });
      expect(process.exitCode).toBe(2);
      expect(JSON.parse(String(out.mock.calls.at(-1)?.[0])).error).toMatch(
        /Can't tell which branch/,
      );
    }
    for (const args of [
      ['change', 'trailers'],
      ['change', '--check'],
    ])
      await expect(program.parseAsync(args, { from: 'user' })).rejects.toMatchObject({
        exitCode: 2,
        message: expect.stringContaining("Can't tell which branch"),
      });
  });
  it('finds the branch change and runs its checks, reporting a failed one too', async () => {
    const { root } = repo();
    mkdirSync(join(root, 'plan/changes'), { recursive: true });
    const file = join(root, 'plan/changes/C-012-inbox.md');
    writeFileSync(
      file,
      '---\nid: C-012\ntitle: Inbox\nmilestone: Texts\ntype: feature\ntouches: {}\ndoneWhen:\n  - node -e "process.exit(0)"\n---\nInbox\n',
    );
    expect(
      await changeResult(undefined, { check: true, json: true }, async () => manifest, root),
    ).toMatchObject({ ok: true, change: { id: 'C-012' }, checks: [{ exitCode: 0 }] });
    writeFileSync(file, readFileSync(file, 'utf8').replace('exit(0)', 'exit(3)'));
    expect(
      await changeResult(undefined, { check: true, json: true }, async () => manifest, root),
    ).toMatchObject({ ok: false, checks: [{ exitCode: 3 }] });
  });

  it('skips other branches and detached HEAD without loading the manifest', async () => {
    const { root, git } = repo('spike');
    const load = vi.fn();
    for (const detached of [false, true]) {
      if (detached) git('checkout', '--detach', '-q');
      expect(branchChange(root)).toBeUndefined();
      expect(await changeResult(undefined, { check: true }, load, root)).toEqual({
        ok: true,
        message: 'Nothing to check: this is not a change branch.',
      });
    }
    expect(load).not.toHaveBeenCalled();
  });

  it('does not skip a change branch whose change file is missing', async () => {
    const { root } = repo();
    await expect(
      changeResult(undefined, { check: true }, async () => manifest, root),
    ).rejects.toThrow(/No change C-012/);
  });
});

describe('ape change trailers on the command line', () => {
  it('prints passing and skipped results for people, and accepts an explicit range', async () => {
    const { root, git } = repo();
    at.root = root;
    git('commit', '-q', '--allow-empty', '-m', valid);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const program = new Command('ape').exitOverride();
    addChangeCommand(program);
    await program.parseAsync(['change', 'trailers', 'main..HEAD'], { from: 'user' });
    expect(process.exitCode).toBe(0);
    expect(log).toHaveBeenCalledWith('Commit trailers passed: main..HEAD.');
    git('switch', '-q', 'main');
    await program.parseAsync(['change', '--check'], { from: 'user' });
    expect(process.exitCode).toBe(0);
    expect(log).toHaveBeenCalledWith('Nothing to check: this is not a change branch.');
  });
  it('accepts the default range and JSON, returning 1 for bad trailers', async () => {
    const { root, git } = repo();
    at.root = root;
    git('commit', '-q', '--allow-empty', '-m', 'skipped hook');
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const program = new Command('ape').exitOverride();
    addChangeCommand(program);
    await program.parseAsync(['change', 'trailers', '--json'], { from: 'user' });
    expect(process.exitCode).toBe(1);
    expect(JSON.parse(String(out.mock.calls[0]?.[0]))).toMatchObject({
      ok: false,
      range: 'origin/main..HEAD',
      problems: [{ commit: expect.any(String) }],
    });
  });

  it('reports a bad range as exit 2 and skips a non-change branch as exit 0', async () => {
    const { root, git } = repo();
    at.root = root;
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const program = new Command('ape').exitOverride();
    addChangeCommand(program);
    await program.parseAsync(['change', 'trailers', 'missing..HEAD', '--json'], { from: 'user' });
    expect(process.exitCode).toBe(2);
    git('switch', '-q', 'main');
    await program.parseAsync(['change', 'trailers', '--json'], { from: 'user' });
    expect(process.exitCode).toBe(0);
    expect(JSON.parse(String(out.mock.calls.at(-1)?.[0]))).toMatchObject({
      ok: true,
      message: expect.any(String),
    });
  });
});

it('the product CI checks the branch chain with history available even after hooks were skipped', () => {
  const file = join(dirname(hook), '../.github/workflows/ci.yml');
  const ci = parse(readFileSync(file, 'utf8'));
  expect(ci.on.push.branches).toContain('change/**');
  const steps = ci.jobs.verify.steps;
  expect(
    steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/checkout@')).with[
      'fetch-depth'
    ],
  ).toBe(0);
  const chain = steps.find(
    (s: { name?: string }) => s.name === 'Check the change and its commit trailers',
  );
  expect(chain.if).toBe("startsWith(github.head_ref || github.ref_name, 'change/')");
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a literal GitHub Actions expression.
  expect(chain.env.CHANGE_BRANCH).toBe('${{ github.head_ref || github.ref_name }}');
  expect(chain.run.trim().split('\n')).toEqual([
    'git switch -C "$CHANGE_BRANCH"',
    'pnpm ape change --check --base origin/main',
    'pnpm ape change trailers origin/main..HEAD',
  ]);
});
