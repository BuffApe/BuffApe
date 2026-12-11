import { appendFileSync, chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import type { AgentsFile } from '@buffcore/contracts/workbench';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  agentLevels,
  committedLevel,
  effectiveLevel,
  writeAgentsFile,
} from './commands/agents-file.ts';
import { mainAgentsFile } from './commands/agents-main-file.ts';
import { approvalRule } from './commands/approval-rules.ts';
import { readAuthoritySync } from './commands/authority-read.ts';
import { GitBusy, holdGit, releaseGit } from './commands/git-safety.ts';
import { authorityBlocked, blockAuthority, pinnedMain } from './commands/ui/chat/acp-hold.ts';
import { openAcpTurn, studioRepo } from './commands/ui/chat/acp-launch.ts';
import { treeHashes } from './commands/ui/host-save.ts';
import { studioSave } from './commands/ui/save-route.ts';
import { commit, git, product, setUp, tearDown } from './test/acp-engine-fixture.ts';

beforeAll(setUp);
afterAll(tearDown);

const turnOf = (root: string) =>
  ({
    chat: { agent: 'copilot', work: 'design', messages: [] },
    tree: root,
    contained: false,
  }) as never;
const BUSY = /Git is busy|Git está ocupado/;
const RULE = ['---', 'merge:', '  kind: one', '  of: [owner@example.test]', '---', ''].join('\n');

/** Commits these settings on the current branch, as the agent would. */
async function commitSettings(root: string, settings: Partial<AgentsFile>, message: string) {
  await writeAgentsFile(root, {
    default: 'claude',
    work: { design: 'copilot' },
    level: 'guide',
    added: ['copilot'],
    ...settings,
  } as AgentsFile);
  commit(root, message);
}

/** A change worktree of `root`'s repository, where the studio's change folders live. */
function worktree(root: string, name: string): string {
  const path = join(root, '.ape', 'worktrees', name);
  git(root, 'worktree', 'add', '-q', '-b', name, path);
  return path;
}

describe('authority reads are verified, and kept by commit', { timeout: 30_000 }, () => {
  it('a forged object on main grants nothing, where a plain read is fooled', async () => {
    const root = await product({ level: 'guide' });
    const id = git(root, 'rev-parse', 'main:plan/agents.md').trim();
    await writeAgentsFile(root, { default: 'claude', work: {}, level: 'auto' } as AgentsFile);
    const forged = readFileSync(join(root, 'plan', 'agents.md'));
    const gitDir = git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir').trim();
    const loose = join(gitDir, 'objects', id.slice(0, 2), id.slice(2));
    chmodSync(loose, 0o644);
    writeFileSync(
      loose,
      deflateSync(Buffer.concat([Buffer.from(`blob ${forged.length}\0`), forged])),
    );
    expect(git(root, 'show', 'main:plan/agents.md')).toContain('level: auto');
    expect(committedLevel(root)).toBe('guide');
    expect(effectiveLevel(root)).toBe('guide');
    expect((await agentLevels(root, true, true)).committed).toBe('guide');
    expect(await mainAgentsFile(root)).toBe('NOT-A-FILE');
  });

  it('reads an unchanged main without git, and a moved main at once', async () => {
    const root = await product({ level: 'guide' });
    const ms = (from: bigint) => Number(process.hrtime.bigint() - from) / 1e6;
    let start = process.hrtime.bigint();
    expect(committedLevel(root)).toBe('guide');
    const first = ms(start);
    const reads = 200;
    start = process.hrtime.bigint();
    for (let read = 0; read < reads; read++) committedLevel(root);
    const each = ms(start) / reads;
    start = process.hrtime.bigint();
    for (let read = 0; read < reads; read++) readAuthoritySync(root, 'plan/agents.md');
    const bare = ms(start) / reads;
    console.log(
      `verified read: first ${first.toFixed(1)} ms; then ${bare.toFixed(3)} ms (${each.toFixed(3)} ms parsed)`,
    );
    expect(each).toBeLessThan(5);
    await commitSettings(root, { level: 'auto' }, 'level auto');
    expect(committedLevel(root)).toBe('auto');
    git(root, 'pack-refs', '--all'); // main from packed-refs
    expect(committedLevel(root)).toBe('auto');
    writeFileSync(join(root, 'plan', 'approvals.md'), RULE);
    commit(root, 'a merge rule');
    expect(approvalRule(root, 'merge')).toMatchObject({ kind: 'one' });
  });
});

describe('pins and blocks are keyed by the repository', { timeout: 30_000 }, () => {
  it('pins a read from a change worktree and a product subfolder during a turn', async () => {
    const root = await product({ level: 'guide' });
    const tree = worktree(root, 'C-001');
    const repo = await studioRepo(root);
    const acp = await openAcpTurn(turnOf(root), root, repo, () => {});
    try {
      writeFileSync(join(root, 'plan', 'approvals.md'), RULE);
      await commitSettings(root, { level: 'auto' }, 'the agent moves main');
      const pinned = pinnedMain(root);
      expect(pinned).toMatch(/^[0-9a-f]{40,64}$/);
      expect(pinnedMain(tree)).toBe(pinned);
      expect(pinnedMain(join(root, 'plan'))).toBe(pinned);
      expect(committedLevel(tree)).toBe('guide');
      expect(approvalRule(tree, 'merge')).toBeUndefined();
    } finally {
      acp.close();
    }
    expect(pinnedMain(tree)).toBeUndefined();
    expect(committedLevel(tree)).toBe('auto');
  });

  it('blocks a worktree path after the product’s check could not finish', async () => {
    const root = await product({ level: 'auto' });
    const tree = worktree(root, 'C-002');
    expect(committedLevel(tree)).toBe('auto');
    blockAuthority(root);
    expect(authorityBlocked(tree)).toBe(true);
    expect(committedLevel(tree)).toBe('guide');
    expect(() => approvalRule(tree, 'merge')).toThrow(/no approval counts/);
    expect(await mainAgentsFile(tree)).toBe('ABSENT');
  });
});

describe('a studio git call held during a turn (GitBusy)', { timeout: 30_000 }, () => {
  async function busy(root: string) {
    const repo = (await studioRepo(root)) as { top: string; gitDir: string };
    const config = join(repo.gitDir, 'config');
    const good = readFileSync(config);
    holdGit(repo, [config]);
    appendFileSync(config, '[planted]\n\tby = agent\n');
    return () => {
      writeFileSync(config, good);
      releaseGit(repo.gitDir, true);
    };
  }

  it('an authority read grants nothing and says git is busy', async () => {
    const root = await product({ level: 'auto' });
    writeFileSync(join(root, 'plan', 'approvals.md'), RULE);
    commit(root, 'a merge rule');
    expect(committedLevel(root)).toBe('auto');
    const restore = await busy(root);
    try {
      expect(committedLevel(root)).toBe('guide');
      expect(() => approvalRule(root, 'merge')).toThrow(BUSY);
      await expect(agentLevels(root, false, true)).rejects.toThrow('levels_unread');
      expect((await agentLevels(root)).committed).toBe('guide');
    } finally {
      restore();
    }
    expect(committedLevel(root)).toBe('auto');
  });

  it('a save says git is busy, and the Save’s own hash waits too', async () => {
    const root = await product();
    writeFileSync(join(root, 'notes.md'), 'a note\n');
    const restore = await busy(root);
    try {
      const reply = (await studioSave(root, { step: 'plan' } as never)) as { detail?: string };
      expect(reply.detail).toMatch(BUSY);
      const plain = async (args: string[]) => git(root, ...args);
      await expect(treeHashes(root, plain, 'HEAD', ['plan/agents.md'])).rejects.toThrow(GitBusy);
    } finally {
      restore();
    }
    const plain = async (args: string[]) => git(root, ...args);
    expect(await treeHashes(root, plain, 'HEAD', ['plan/agents.md'])).toHaveLength(1);
  });
});
