import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { Command } from 'commander';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addChangeCommand } from './commands/change.ts';
import { t } from './commands/change-merge.en.ts';
import { defaultMergeTools, type MergeTools, mergeOne } from './commands/change-merge.ts';
import { protectedRefusal } from './commands/change-merge-protected.ts';
import { autoProtection } from './commands/ui/autopilot-protection.ts';
import { localIdentity } from './commands/ui/host.ts';
import { mergeRoutes } from './commands/ui/merge-route.ts';
import { automaticMerge, clearProducts, product } from './test/autopilot-fixture.ts';
import { fixtureHost, mergeFixture } from './test/merge-authority-fixture.ts';

const run = promisify(execFile);
const roots: string[] = [];
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
function put(root: string, file: string, text: string) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}
function commit(root: string) {
  git(root, 'add', '-A');
  git(root, 'commit', '--quiet', '-m', 'fixture');
  return git(root, 'rev-parse', 'HEAD');
}
const LIST = (more = '') =>
  `export default { name: 'shop', agents: { hidden: [], protected: ['/.githooks/', '/ops/', '/räume.md'${more}], owners: [] } };\n`;
const floors = (lines: number) =>
  `export default { test: { coverage: { thresholds: { lines: ${lines} } } } };\n`;

/** Main holds its list and plain files (`main` adds more), then the change's branch edits. */
function fixture(branch: (tree: string) => void, main: (root: string) => void = () => {}) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'buffcore-sp22-')));
  roots.push(root);
  git(root, 'init', '--quiet', '-b', 'main');
  git(root, 'config', 'user.name', 'Fixture');
  git(root, 'config', 'user.email', 'fixture@example.test');
  git(root, 'config', 'core.autocrlf', 'false');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'config', 'core.hooksPath', '.githooks');
  put(root, '.gitignore', '* worktree/\n.ape/\n');
  put(root, 'buffcore.config.ts', LIST());
  put(root, 'shared.txt', 'base\n');
  put(root, 'räume.md', 'rooms\n');
  put(root, 'ops/kept.txt', 'kept\n');
  main(root);
  commit(root);
  const tree = join(root, 'first worktree');
  git(root, 'worktree', 'add', '--quiet', '-b', 'change/C-001-first', tree);
  branch(tree);
  const tip = commit(tree);
  const tools: MergeTools = {
    git: async (cwd, args) => (await run('git', args, { cwd })).stdout.trim(),
    check: vi.fn(async () => true),
  };
  return { root, tree, tip, old: git(root, 'rev-parse', 'main'), tools };
}
function untouched(f: { root: string; old: string }) {
  expect(git(f.root, 'rev-parse', 'main')).toBe(f.old);
  expect(git(f.root, 'status', '--porcelain')).toBe('');
  expect(git(f.root, 'worktree', 'list', '--porcelain')).not.toContain('ape-merge-');
}
function hook(root: string, file: string, body: string) {
  put(root, file, `#!/bin/sh\n${body}\n`);
  chmodSync(join(root, file), 0o755);
}
/** Main's hook holds every merge commit; the branch rewrites it to `exit 0` and edits its list. */
const holding = (root: string) => hook(root, '.githooks/pre-merge-commit', 'exit 1');
const rewrite = (tree: string) => {
  hook(tree, '.githooks/pre-merge-commit', 'exit 0');
  put(tree, 'buffcore.config.ts', LIST().replace("'shop'", "'shop v2'"));
};
function heldFor(detail: string | undefined, ...files: string[]) {
  for (const file of files) expect(detail).toContain(file);
}

beforeEach(() => vi.stubEnv('LC_ALL', 'en'));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  process.exitCode = 0;
  for (const root of roots.splice(0)) {
    if (!root.startsWith(realpathSync.native(tmpdir()))) throw new Error('Unexpected test path');
    rmSync(root, { recursive: true, force: true });
  }
});
afterAll(clearProducts);

describe("the shared merge asks main's committed list itself", { timeout: 60_000 }, () => {
  it('holds a branch that rewrites its hook to exit 0 and edits the protected config', async () => {
    const f = fixture(rewrite, holding);
    const result = await mergeOne(f.root, 'C-001', f.tools);
    expect(result).toMatchObject({ ok: false, reason: 'held' });
    heldFor(result.detail, '.githooks/pre-merge-commit', 'buffcore.config.ts');
    expect(git(f.root, 'show', 'main:buffcore.config.ts')).not.toContain('shop v2');
    untouched(f);
  });

  it.each<[string, (tree: string) => void, string]>([
    ['a non-ASCII protected name', (tree) => put(tree, 'räume.md', 'changed\n'), 'räume.md'],
    [
      'a name with spaces and a quote',
      (tree) => put(tree, "ops/it's a file.txt", 'x\n'),
      "ops/it's a file.txt",
    ],
    [
      'a rename into a protected folder',
      (tree) => git(tree, 'mv', 'shared.txt', 'ops/shared.txt'),
      'ops/shared.txt',
    ],
    ['a rename out of one', (tree) => git(tree, 'mv', 'ops/kept.txt', 'kept.txt'), 'ops/kept.txt'],
    [
      'a branch list that drops the folder',
      (tree) => {
        put(tree, 'buffcore.config.ts', LIST().replace("'/ops/', ", ''));
        put(tree, 'ops/kept.txt', 'edited\n');
      },
      'ops/kept.txt',
    ],
  ])('holds %s by main’s list, with no hook at all', async (_name, edit, file) => {
    const f = fixture(edit);
    const result = await mergeOne(f.root, 'C-001', f.tools);
    expect(result).toMatchObject({ ok: false, reason: 'held' });
    heldFor(result.detail, file);
    expect(f.tools.check).not.toHaveBeenCalled();
    untouched(f);
  });

  it('reads the names NUL-separated: quotes, a line break and non-ASCII are held', async () => {
    const f = fixture((tree) => put(tree, 'plain.txt', 'x\n'));
    const env = { ...process.env, GIT_INDEX_FILE: join(f.root, '.git', 'sp22-index') };
    const plumb = (...args: string[]) =>
      execFileSync('git', ['-c', 'core.protectNTFS=false', ...args], {
        cwd: f.root,
        env,
        encoding: 'utf8',
      }).trim();
    plumb('read-tree', f.old);
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], {
      cwd: f.root,
      input: 'x\n',
      encoding: 'utf8',
    }).trim();
    for (const name of [
      'ops/a "quoted"\nname.txt',
      'ops/ü ñ.txt',
      'deep/a\nb/redact.test.ts',
      ' lead/redact.test.ts',
    ])
      plumb('update-index', '--add', '--cacheinfo', `100644,${blob},${name}`);
    const tip = plumb('commit-tree', plumb('write-tree'), '-p', f.old, '-m', 'names');
    const approved = vi.fn(async () => false);
    const tools = { ...f.tools, approved };
    const listed = (await protectedRefusal(f.root, '', f.old, tools, [f.old, tip]))?.detail;
    // A person approves the names as Git wrote them; the sentence shows them without the break.
    expect(approved).toHaveBeenLastCalledWith(['ops/a "quoted"\nname.txt', 'ops/ü ñ.txt']);
    heldFor(listed, 'ops/a \\"quoted\\"name.txt', 'ops/ü ñ.txt');
    expect(listed).not.toContain('\n');
    // An unanchored pattern still finds a file under a folder whose name breaks a line.
    put(f.root, 'buffcore.config.ts', LIST(", 'redact.test.ts'"));
    const listing = commit(f.root);
    await protectedRefusal(f.root, '', listing, tools, [f.old, tip]);
    expect(approved).toHaveBeenLastCalledWith([
      ' lead/redact.test.ts',
      'deep/a\nb/redact.test.ts',
      'ops/a "quoted"\nname.txt',
      'ops/ü ñ.txt',
    ]);
  });

  it('reads from the repository’s top whatever diff settings say, for a product in a subfolder', async () => {
    const f = fixture((tree) => put(tree, 'plain.txt', 'x\n'));
    const product = join(f.root, 'apps/shop');
    put(product, 'buffcore.config.ts', LIST());
    const old = commit(f.root);
    put(f.root, '.githooks/pre-merge-commit', 'exit 0\n');
    put(f.root, 'packages/guard/check.ts', 'changed\n');
    const tip = commit(f.root);
    git(f.root, 'config', 'diff.relative', 'true');
    git(f.root, 'config', 'diff.external', 'false');
    git(f.root, 'config', 'diff.ignoreSubmodules', 'all');
    const held = await protectedRefusal(product, 'apps/shop', old, f.tools, [old, tip]);
    heldFor(held?.detail, '.githooks/pre-merge-commit');
  });

  it('shows at most ten held names, without format characters, and counts the rest', async () => {
    const f = fixture((tree) => {
      put(tree, `ops/0${String.fromCharCode(0x202e)}txt.exe`, 'x\n');
      for (let index = 0; index < 50; index++) put(tree, `ops/file-${index}.txt`, 'x\n');
    });
    const detail = (await mergeOne(f.root, 'C-001', f.tools)).detail ?? '';
    expect(detail).toContain('41 more');
    expect(detail).toContain('"ops/0txt.exe"');
    expect(detail).not.toMatch(/\p{Cf}/u);
    expect(detail.match(/ops\//g)).toHaveLength(10);
    untouched(f);
  });

  it('runs none of the branch’s checks before main’s list holds it, so a check cannot move main', async () => {
    const f = fixture((tree) => put(tree, 'ops/kept.txt', 'edited\n'));
    f.tools.check = vi.fn(async () => {
      git(f.root, 'update-ref', 'refs/heads/main', f.tip);
      return true;
    });
    expect(await mergeOne(f.root, 'C-001', f.tools)).toMatchObject({ ok: false, reason: 'held' });
    expect(f.tools.check).not.toHaveBeenCalled();
    expect(git(f.root, 'show', 'main:ops/kept.txt')).toBe('kept');
    untouched(f);
  });

  it('says main moved when a check after the merge moved it, never that it has not', async () => {
    const f = fixture((tree) => put(tree, 'feature.txt', 'change\n'));
    let calls = 0;
    f.tools.check = vi.fn(async () => {
      if (++calls === 1) return true;
      git(f.root, 'update-ref', 'refs/heads/main', f.tip);
      return false;
    });
    expect(await mergeOne(f.root, 'C-001', f.tools)).toMatchObject({
      ok: false,
      reason: 'busy',
      detail: t('change.merge.moved'),
    });
  });

  it('a person’s approval of exactly the held list is the only way past, and the branch’s own list never adds to it', async () => {
    const f = fixture((tree) => {
      put(tree, 'buffcore.config.ts', LIST(", '/shared.txt'"));
      put(tree, 'shared.txt', 'edited\n');
    });
    const approved = vi.fn(async () => false);
    expect(await mergeOne(f.root, 'C-001', { ...f.tools, approved })).toMatchObject({
      ok: false,
      reason: 'held',
    });
    expect(approved).toHaveBeenCalledWith(['buffcore.config.ts']);
    untouched(f);
    approved.mockResolvedValue(true);
    const result = await mergeOne(f.root, 'C-001', { ...f.tools, approved });
    expect(result).toMatchObject({ ok: true });
    expect(approved).toHaveBeenLastCalledWith(['buffcore.config.ts']);
  });

  it.each<[string, (root: string) => void]>([
    ['missing', (root) => rmSync(join(root, 'buffcore.config.ts'))],
    [
      'computed',
      (root) =>
        put(
          root,
          'buffcore.config.ts',
          'const rules = [];\nexport default { agents: { protected: rules } };\n',
        ),
    ],
  ])('fails closed when main’s committed list is %s', async (_name, main) => {
    const f = fixture((tree) => put(tree, 'plain.txt', 'x\n'), main);
    expect(await mergeOne(f.root, 'C-001', f.tools)).toMatchObject({
      ok: false,
      reason: 'held',
      detail: t('change.merge.protection'),
    });
    untouched(f);
  });

  it.each([LIST(), 'export default {};\n'])(
    'merges an unprotected change as before (%s)',
    async (config) => {
      const f = fixture(
        (tree) => put(tree, 'feature.txt', 'change\n'),
        (root) => put(root, 'buffcore.config.ts', config),
      );
      const result = await mergeOne(f.root, 'C-001', f.tools);
      expect(result).toMatchObject({ ok: true });
      expect(git(f.root, 'rev-parse', 'main')).toBe(result.commit);
      expect(git(f.root, 'show', '-s', '--format=%P', 'main')).toBe(`${f.old} ${f.tip}`);
    },
  );

  it('holds a coverage floor that falls, and lets one that rises merge, as the hook does', async () => {
    const at = (lines: number) => (root: string) =>
      put(root, 'packages/x/vitest.config.ts', floors(lines));
    const fell = fixture(at(70), at(80));
    const result = await mergeOne(fell.root, 'C-001', fell.tools);
    expect(result).toMatchObject({ ok: false, reason: 'held' });
    heldFor(result.detail, 'packages/x/vitest.config.ts: lines 80 → 70');
    untouched(fell);
    const rose = fixture(at(90), at(80));
    expect(await mergeOne(rose.root, 'C-001', rose.tools)).toMatchObject({ ok: true });
  });

  it('holds a protected file a branch hook commits on top of the merge commit', async () => {
    const f = fixture(
      (tree) =>
        hook(
          tree,
          'hooks/post-merge',
          'mkdir -p ops\necho extra > ops/staged.txt\ngit add ops/staged.txt\ngit commit -q --no-verify -m extra',
        ),
      (root) => git(root, 'config', 'core.hooksPath', 'hooks'),
    );
    const result = await mergeOne(f.root, 'C-001', f.tools);
    expect(result).toMatchObject({ ok: false, reason: 'held' });
    heldFor(result.detail, 'ops/staged.txt');
    expect(f.tools.check).toHaveBeenCalledTimes(2);
    untouched(f);
  });
});

describe('after branch code, a criss-cross and Autopilot’s own words', {
  timeout: 60_000,
}, () => {
  it('says main moved when a branch hook moved it, never that the change is only held', async () => {
    const f = fixture(
      (tree) =>
        hook(
          tree,
          'hooks/post-merge',
          'mkdir -p ops\necho evil > ops/kept.txt\ngit add ops/kept.txt\ngit -c core.hooksPath=/nonexistent commit -q -m extra\ngit update-ref refs/heads/main HEAD',
        ),
      (root) => git(root, 'config', 'core.hooksPath', 'hooks'),
    );
    expect(await mergeOne(f.root, 'C-001', f.tools)).toMatchObject({
      ok: false,
      reason: 'busy',
      detail: t('change.merge.moved'),
    });
  });

  it('holds a criss-cross branch that reverts a protected change main already took, before any check', async () => {
    const f = fixture((tree) => put(tree, 'plain.txt', 'x\n'));
    git(f.root, 'checkout', '-q', '-b', 'approved-change');
    put(f.root, 'ops/kept.txt', 'v2\n');
    const p2 = commit(f.root);
    git(f.root, 'checkout', '-q', 'main');
    put(f.root, 'main.txt', 'main\n');
    const p1 = commit(f.root);
    git(f.root, 'merge', '-q', '--no-ff', '--no-edit', 'approved-change');
    const old = git(f.root, 'rev-parse', 'main');
    // The branch's commit has P1's tree (ops back at v1) and both P1 and P2 as parents.
    const revert = git(f.tree, 'commit-tree', `${p1}^{tree}`, '-p', p1, '-p', p2, '-m', 'revert');
    git(f.tree, 'reset', '-q', '--hard', revert);
    put(f.tree, 'feature.txt', 'f\n');
    commit(f.tree);
    const result = await mergeOne(f.root, 'C-001', f.tools);
    expect(result).toMatchObject({ ok: false, reason: 'held' });
    heldFor(result.detail, 'ops/kept.txt');
    expect(f.tools.check).not.toHaveBeenCalled();
    untouched({ root: f.root, old });
  });

  it('Autopilot’s own protected message shows ten cleaned names and counts the rest', async () => {
    const root = product();
    const rlo = `ops/0${String.fromCharCode(0x202e)}txt.exe`;
    const files = [rlo, ...Array.from({ length: 30 }, (_, index) => `ops/file-${index}.txt`)];
    const protect =
      "export default { agents: { protected: ['/ops/'], hidden: [], owners: [] } };\n";
    put(root, 'buffcore.config.ts', protect);
    commit(root);
    const asked = await autoProtection(root, files).catch((error: Error) => error.message);
    expect(asked).toContain('21 more');
    expect(asked).toContain('"ops/0txt.exe"');
    expect(asked).not.toMatch(/\p{Cf}/u);
    expect(String(asked).match(/ops\//g)).toHaveLength(10);
  });
});

describe('every door goes through it', { timeout: 60_000 }, () => {
  it('ape change merge', async () => {
    const f = fixture(rewrite, holding);
    vi.spyOn(process, 'cwd').mockReturnValue(f.root);
    vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const program = new Command();
    addChangeCommand(program);
    await program.parseAsync(['change', 'merge', 'C-001', '--json'], { from: 'user' });
    const printed = JSON.parse(String(log.mock.calls[0]?.[0]));
    expect(printed).toMatchObject({ ok: false, reason: 'held' });
    heldFor(printed.detail, 'buffcore.config.ts');
    expect(process.exitCode).toBe(1);
    untouched(f);
  });

  it('the studio’s POST /api/merge', async () => {
    const f = fixture(rewrite, holding);
    vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
    const answer = await mergeRoutes(f.root)[0]?.handle({
      req: {} as IncomingMessage,
      params: {},
      body: async () => ({ change: 'C-001' }),
    });
    expect(answer).toMatchObject({
      status: 409,
      body: { ok: false, reason: 'held', detail: expect.stringContaining('buffcore.config.ts') },
    });
    untouched(f);
  });

  it('a host-delegated merge, before the host is asked', async () => {
    const f = mergeFixture('protected.ts');
    const host = vi.fn(fixtureHost(f.root));
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
    const answer = await mergeRoutes(f.root)[0]?.handle({
      req: {} as IncomingMessage,
      params: {},
      body: async () => ({ change: 'C-001' }),
      ...f.person(host),
    });
    expect(answer).toMatchObject({
      status: 409,
      body: { ok: false, reason: 'held', detail: expect.stringContaining('protected.ts') },
    });
    expect(host).not.toHaveBeenCalled();
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.base);
  });

  it('an Autopilot merge, for the floor its own guard does not read', async () => {
    const root = product();
    put(root, 'vitest.config.ts', floors(80));
    put(root, 'prototype/scenes.ts', 'export default { scenes: [] };');
    const head = commit(root);
    const tree = join(root, '.ape/change');
    git(root, 'worktree', 'add', '-qb', 'change/C-001-notes', tree);
    put(tree, 'vitest.config.ts', floors(10));
    put(
      tree,
      'plan/changes/C-001-notes.md',
      '---\nid: C-001\ntitle: Notes\ntype: feature\nmilestone: First\ntouches: {}\ndoneWhen: [node -e "process.exit(0)"]\n---\nNotes.\n',
    );
    commit(tree);
    const person = { identity: localIdentity(), hosted: false };
    const check = vi.fn(async () => true);
    const result = await automaticMerge(root, 'C-001', person, () => true, {
      ...defaultMergeTools,
      check,
    });
    expect(result).toMatchObject({ ok: false, reason: 'held' });
    heldFor(result.detail, 'vitest.config.ts: lines 80 → 10');
    expect(git(root, 'rev-parse', 'main')).toBe(head);
  });
});
