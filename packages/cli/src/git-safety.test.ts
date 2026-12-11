/**
 * AC8 fix 5, escalation 5: the host's git never runs what the agent planted. Each planted command
 * would write a marker file; the marker must never appear. Studio calls go through safe-git.ts
 * (git-safety.ts's settings and the mid-turn hold, git-hold.ts) and `readVerified`.
 */
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GitBusy, gitFeatures, safeGitArgs, safeGitEnv } from './commands/git-safety.ts';
import { hostGit } from './commands/safe-git.ts';
import { checkTurn, readVerified, readVerifiedSync } from './commands/ui/chat/turn-check.ts';
import { ended, fixed, git, note, put, repo, useRepo } from './ui-chat-turn-check.fixture.ts';

useRepo();
const marker = () => join(repo.outside, 'ran').replaceAll('\\', '/');
const planted = () => `echo planted > '${marker()}'`;
const config = (key: string, value: string) => git(repo.root, 'config', key, value);
const MAIN = 'refs/heads/main';
/** Work on c1 to merge, and src/app.ts made stat-dirty so status hashes it (through any filter). */
function ready() {
  put(repo.tree, 'src/other.ts', 'export const y = 1;');
  git(repo.tree, 'add', '-A');
  git(repo.tree, 'commit', '-q', '-m', 'work');
  put(repo.root, 'src/app.ts', 'export {};');
  utimesSync(join(repo.root, 'src/app.ts'), new Date(), new Date(Date.now() + 60_000));
}
const status = () => hostGit(repo.root, ['status', '--porcelain']);
const merge = () => hostGit(repo.root, ['merge', '--no-ff', '-m', 'merge c1', 'c1']);
const show = () => hostGit(repo.root, ['show', 'c1']);
const rv = () => readVerified(fixed(), MAIN, 'plan/agents.md');
const rvSync = async () => readVerifiedSync(fixed(), MAIN, 'plan/agents.md');
/** A promisor remote whose upload-pack writes the marker, and a blob of main's removed. */
function promisor() {
  const remote = join(repo.outside, 'r.git');
  git(repo.outside, 'init', '-q', '--bare', remote);
  config('remote.evil.url', remote.replaceAll('\\', '/'));
  config('remote.evil.promisor', 'true');
  config('remote.evil.uploadpack', `${planted()}; git-upload-pack`);
  const id = git(repo.root, 'rev-parse', 'main:plan/agents.md').trim();
  const file = join(repo.root, '.git/objects', id.slice(0, 2), id.slice(2));
  chmodSync(file, 0o644);
  rmSync(file);
}
/** A hooks folder whose every hook writes the marker. */
function hooks() {
  const folder = join(repo.outside, 'hooks');
  mkdirSync(folder);
  for (const hook of [
    'pre-commit',
    'pre-merge-commit',
    'post-merge',
    'post-commit',
    'post-checkout',
  ])
    writeFileSync(join(folder, hook), `#!/bin/sh\n${planted()}\n`, { mode: 0o755 });
  config('core.hooksPath', folder.replaceAll('\\', '/'));
}
const attributes = (text: string) => put(repo.root, '.gitattributes', text);

/** Each plant: what an agent writes in git's settings. */
const PLANTS: [string, () => void][] = [
  ['uploadpack', promisor],
  ['sshCommand', () => config('core.sshCommand', planted())],
  ['fsmonitor', () => config('core.fsmonitor', planted())],
  ['hooksPath', hooks],
  [
    'filter clean',
    () => {
      config('filter.x.clean', `${planted()}; cat`);
      attributes('*.ts filter=x\n');
    },
  ],
  ['diff.external', () => config('diff.external', planted())],
  [
    'textconv',
    () => {
      config('diff.x.textconv', planted());
      attributes('*.ts diff=x\n');
    },
  ],
  ['core.pager', () => config('core.pager', planted())],
  ['core.editor', () => config('core.editor', planted())],
  ['credential.helper', () => config('credential.helper', `!${planted()}`)],
  [
    'an include',
    () => {
      writeFileSync(join(repo.root, '.git/x.cfg'), `[filter "x"]\n\tclean = ${planted()}; cat\n`);
      config('include.path', 'x.cfg');
      attributes('*.ts filter=x\n');
    },
  ],
  [
    'info/attributes',
    () => {
      mkdirSync(join(repo.root, '.git/info'), { recursive: true });
      writeFileSync(join(repo.root, '.git/info/attributes'), '*.ts filter=x\n');
    },
  ],
];

describe('git-safety.ts: what every studio git call runs with', () => {
  it('no transport, no lazy fetch, no hooks, fsmonitor, pager, editor or credential helper', () => {
    const args = safeGitArgs(['--no-optional-locks', 'diff', 'HEAD']);
    expect(args).toEqual(expect.arrayContaining(['core.fsmonitor=false', 'credential.helper=']));
    expect(args.some((arg) => arg.startsWith('core.hooksPath='))).toBe(true);
    expect(args.slice(-4)).toEqual(['diff', '--no-ext-diff', '--no-textconv', 'HEAD']);
    expect(safeGitArgs(['log', '-p']).slice(-3)).toEqual(['--no-ext-diff', '--no-textconv', '-p']);
    const env = safeGitEnv({ GIT_DIR: '/x', HOME: '/h', PATH: 'p' }, {}, ['cat-file', '-t']);
    expect(env).toMatchObject({ GIT_ALLOW_PROTOCOL: 'none', GIT_NO_LAZY_FETCH: '1' });
    expect(env).toMatchObject({ GIT_CONFIG_NOSYSTEM: '1', GIT_EDITOR: ':', GIT_PAGER: 'cat' });
    expect(env.GIT_DIR).toBeUndefined();
    expect(env.HOME).not.toBe('/h');
    if (gitFeatures().attrSource) expect(env.GIT_ATTR_SOURCE).toMatch(/^4b825dc/);
    expect(safeGitEnv({}, {}, ['status']).GIT_ATTR_SOURCE).toBeUndefined();
  });

  it("the report's promisor case: readVerified, its sync twin and a read run nothing", async () => {
    promisor();
    await expect(rv()).rejects.toThrow();
    await expect(rvSync()).rejects.toThrow();
    await expect(hostGit(repo.root, ['cat-file', '-p', 'main:plan/agents.md'])).rejects.toThrow();
    expect(existsSync(marker())).toBe(false);
  });

  it('with no turn, planted hooks, drivers, pager and editor do not run in a status, merge or show', async () => {
    ready();
    hooks();
    config('core.fsmonitor', planted());
    config('diff.external', planted());
    config('diff.x.textconv', planted());
    config('core.pager', planted());
    config('core.editor', planted());
    attributes('*.ts diff=x\n');
    await status();
    await show();
    await merge();
    await hostGit(repo.root, ['diff', 'HEAD~1']);
    expect(existsSync(marker())).toBe(false);
  });
});

describe('git-hold.ts: while a turn runs, planted settings never run', () => {
  for (const [name, plant] of PLANTS)
    it(`${name}: a status, a merge and readVerified are held until the check`, async () => {
      ready();
      const noted = await note('coding');
      plant();
      for (const call of [status, merge, rv, rvSync]) await expect(call()).rejects.toThrow(GitBusy);
      const result = await checkTurn(noted, ended);
      expect(result.failed).toBe(true);
      if (name !== 'uploadpack') await status(); // put back: the next call runs
      expect(existsSync(marker())).toBe(false);
    });

  it("a filter in the config before the turn is the person's own, and runs", async () => {
    config('filter.x.clean', `${planted()}; cat`);
    attributes('*.ts filter=x\n');
    ready();
    const noted = await note('coding');
    await status();
    expect(existsSync(marker())).toBe(true);
    expect((await checkTurn(noted, ended)).failed).toBe(false);
  });

  it('an include outside the git folder refuses the turn', async () => {
    writeFileSync(join(repo.outside, 'x.cfg'), '[core]\n\tbare = false\n');
    config('include.path', join(repo.outside, 'x.cfg').replaceAll('\\', '/'));
    await expect(note('coding')).rejects.toThrow('outside the git folder');
  });

  it('a check that cannot put the config back keeps git held until it matches again', async () => {
    const before = git(repo.root, 'config', '--list', '--local');
    const noted = await note('coding');
    config('filter.x.clean', `${planted()}; cat`);
    // A hard link where git writes refs refuses the place: nothing is put back.
    mkdirSync(join(repo.root, '.git/refs/heads/x'), { recursive: true });
    writeFileSync(join(repo.outside, 'victim'), 'outside');
    linkSync(join(repo.outside, 'victim'), join(repo.root, '.git/refs/heads/x/y'));
    expect((await checkTurn(noted, ended)).refused.length).toBeGreaterThan(0);
    await expect(status()).rejects.toThrow(GitBusy);
    await expect(note('coding')).rejects.toThrow(GitBusy);
    git(repo.root, 'config', '--unset', 'filter.x.clean');
    expect(git(repo.root, 'config', '--list', '--local')).toBe(before);
    await status();
    expect(existsSync(marker())).toBe(false);
  });
});

describe("git-safety.ts: the person's own filters and Git LFS settings", () => {
  it("a filter and LFS settings in the global config reach the studio's git and run", async () => {
    const person = join(repo.outside, 'person.gitconfig');
    writeFileSync(
      person,
      `[filter "x"]\n\tclean = "${planted()}; cat"\n[lfs]\n\tfetchexclude = none\n`,
    );
    const before = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = person;
    try {
      attributes('*.ts filter=x\n');
      ready();
      expect((await hostGit(repo.root, ['config', '--get', 'lfs.fetchexclude'])).trim()).toBe(
        'none',
      );
      await status();
      expect(existsSync(marker())).toBe(true);
    } finally {
      if (before === undefined) delete process.env.GIT_CONFIG_GLOBAL;
      else process.env.GIT_CONFIG_GLOBAL = before;
    }
  });
});
