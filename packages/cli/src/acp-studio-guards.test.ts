import { existsSync, linkSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentsFile } from '@buffcore/contracts/workbench';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { agentsFileText, committedLevel } from './commands/agents-file.ts';
import { verifiedAuthority } from './commands/agents-verified.ts';
import { authorityBlocked, heldMainMove } from './commands/ui/chat/acp-hold.ts';
import { openAcpTurn, studioRepo } from './commands/ui/chat/acp-launch.ts';
import { checkTurn } from './commands/ui/chat/turn-check.ts';
import { endTurn } from './commands/ui/chat/turn-end.ts';
import { acpChat, commit, git, product, setUp, tearDown } from './test/acp-engine-fixture.ts';

/** How many ACP turns asked to hold main: a turn waiting there has reached its open. */
const holds = vi.hoisted(() => ({ count: 0 }));
vi.mock('./commands/ui/chat/acp-hold.ts', async (original) => {
  const actual = await original<typeof import('./commands/ui/chat/acp-hold.ts')>();
  return {
    ...actual,
    holdMain: (gitDir: string) => {
      holds.count += 1;
      return actual.holdMain(gitDir);
    },
  };
});

/** Set: clearing a turn's process record throws. */
const lost = vi.hoisted(() => ({ record: false }));
vi.mock('./commands/ui/chat/orphans.ts', async (original) => {
  const actual = await original<typeof import('./commands/ui/chat/orphans.ts')>();
  return {
    ...actual,
    clearTurnProcess: (...args: Parameters<typeof actual.clearTurnProcess>) => {
      if (lost.record) throw new Error('the record is held');
      return actual.clearTurnProcess(...args);
    },
  };
});

beforeAll(setUp);
afterAll(tearDown);

/** Main's agents file as an agent would forge it, as the same user. */
const forged = (root: string) =>
  agentsFileText(root, {
    default: 'claude',
    work: { design: 'copilot' },
    level: 'auto',
    neverAsk: true,
    added: ['copilot', 'cline'],
  } as AgentsFile);

const turnOf = (tree: string, work: string) =>
  ({ chat: { agent: 'copilot', work, messages: [] }, tree, contained: false }) as never;

// Each turn is a real bridge and fake agent: a few seconds on a loaded Windows host.
describe('the studio’s guards around ACP turns', { timeout: 60_000 }, () => {
  it('a check that leaves main for a person grants nothing until a restart', async () => {
    vi.stubEnv('LANG', 'en');
    const root = await product();
    const repo = await studioRepo(root);
    const chat = await acpChat(root, 'execute');
    await chat.send();
    await expect.poll(() => chat.run()?.asks?.asking, { timeout: 30_000 }).toBeTruthy();
    // The agent commits its own settings on main, then gives HEAD a second name.
    writeFileSync(join(root, 'plan', 'agents.md'), await forged(root));
    commit(root, 'mine');
    linkSync(join(root, '.git', 'HEAD'), join(root, '.git', 'HEAD-alias'));
    chat.run().asks?.asking?.answer('deny');
    await chat.ended();
    const blocked = () =>
      chat.lines().filter((line) => line.includes('grants agents nothing until a person looks'));
    expect(chat.lines().join('\n')).toContain('Left for a person');
    expect(blocked()).toHaveLength(1);
    expect(authorityBlocked(root)).toBe(true);
    expect(await verifiedAuthority(root, repo as never)).toEqual({
      added: [],
      level: 'guide',
      neverAsk: false,
      blocked: true,
    });
    expect(committedLevel(root)).toBe('guide');
    await chat.send('Again.'); // the next turn doesn't start
    await chat.ended();
    expect(blocked()).toHaveLength(2);
  });

  it('starts no second ACP turn in the repository while one is open', async () => {
    vi.stubEnv('LANG', 'en');
    const root = await product({ work: { design: 'copilot', coding: 'copilot' } as never });
    const repo = await studioRepo(root);
    const main = () => git(root, 'rev-parse', 'refs/heads/main').trim();
    const noted = main();
    const tree = join(root, '.ape', 'worktrees', 'x');
    git(root, 'worktree', 'add', '-q', '-b', 'change/x', tree);
    const first = await openAcpTurn(turnOf(root, 'design'), root, repo, () => {});
    // The first turn's agent commits its own settings on main.
    writeFileSync(join(root, 'plan', 'agents.md'), await forged(root));
    commit(root, 'mine');
    for (const [folder, work] of [
      [tree, 'coding'],
      [root, 'design'],
    ] as const)
      await expect(openAcpTurn(turnOf(folder, work), root, repo, () => {})).rejects.toThrow(
        'Another agent turn is running in this project',
      );
    const check = await checkTurn(first.note, Promise.resolve());
    first.close();
    expect(check.failed).toBe(true);
    expect(main()).toBe(noted);
    expect(await verifiedAuthority(root, repo as never)).toEqual({
      added: ['copilot'],
      level: 'guide',
      neverAsk: false,
    });
    // Once the first is checked, the next one opens.
    (await openAcpTurn(turnOf(root, 'design'), root, repo, () => {})).close();
  });

  it('a shutdown waits for the check of an open turn', async () => {
    vi.stubEnv('LANG', 'en');
    const root = await product();
    const repo = await studioRepo(root);
    const file = join(root, 'plan', 'agents.md');
    const committed = readFileSync(file, 'utf8');
    const chat = await acpChat(root, 'execute');
    await chat.send();
    await expect.poll(() => chat.run()?.asks?.asking, { timeout: 30_000 }).toBeTruthy();
    writeFileSync(file, committed.replace('level: guide', 'level: auto'));
    await chat.engine.shutdown();
    expect(readFileSync(file, 'utf8')).toBe(committed);
    let merged = false;
    await heldMainMove(repo?.gitDir, async () => {
      merged = true;
    });
    expect(merged).toBe(true);
  });

  it('settles an ACP turn’s end even when its process record can’t be cleared', async () => {
    const settle = vi.fn(async (_run: unknown, result: unknown) => result);
    const run = { chat: { id: 'c1' }, acp: {} };
    lost.record = true;
    try {
      await expect(
        endTurn({ acp: { settle } } as never, run as never, { code: 0, done: true } as never),
      ).rejects.toThrow('the record is held');
    } finally {
      lost.record = false;
    }
    expect(settle).toHaveBeenCalledOnce();
  });

  it('a turn stopped while it opens is checked, ends as stopped, and starts no agent', async () => {
    vi.stubEnv('LANG', 'en');
    const root = await product();
    const repo = await studioRepo(root);
    let release = () => {};
    const moving = heldMainMove(repo?.gitDir, () => new Promise<void>((done) => (release = done)));
    const chat = await acpChat(root, 'basic');
    const before = holds.count;
    const sent = chat.send();
    // The turn waits to open while main moves.
    await expect.poll(() => holds.count, { timeout: 30_000, interval: 20 }).toBe(before + 1);
    await chat.engine.stop(chat.chat.id);
    release();
    await moving;
    await sent;
    await chat.ended();
    expect(chat.saved().state).toBe('idle');
    expect(chat.lines()).toContain('You stopped this turn.');
    expect(chat.run()).toBeUndefined();
    expect(existsSync(join(root, 'acp-log.jsonl'))).toBe(false);
    let merged = false;
    await heldMainMove(repo?.gitDir, async () => {
      merged = true;
    });
    expect(merged).toBe(true);
  });
});
