import type { ChildProcess } from 'node:child_process';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import type { AgentsFile, Level } from '@buffcore/contracts/workbench';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { agentLevels, committedLevel, writeAgentsFile } from './commands/agents-file.ts';
import { mainAgentsFile } from './commands/agents-main-file.ts';
import { verifiedAuthority } from './commands/agents-verified.ts';
import { approvalRule } from './commands/approval-rules.ts';
import { acpAdapter } from './commands/ui/chat/acp-adapter.ts';
import {
  blockAuthority,
  heldMainMove,
  holdMain,
  noteStudioWrite,
  pinnedMain,
  toldMainMove,
} from './commands/ui/chat/acp-hold.ts';
import { settleAcp, stopAcp } from './commands/ui/chat/acp-input.ts';
import { openAcpTurn, studioRepo } from './commands/ui/chat/acp-launch.ts';
import { parseAcpLine } from './commands/ui/chat/parse-acp.ts';
import { askCard } from './commands/ui/chat/permission-ask.ts';
import type { TurnNote } from './commands/ui/chat/turn-check.ts';
import { commit, git, product, setUp, tearDown } from './test/acp-engine-fixture.ts';
import { fake } from './test/acp-turn-helper.ts';

beforeAll(setUp);
afterAll(tearDown);

const turnOf = (root: string, agent = 'copilot', contained = false) =>
  ({ chat: { agent, work: 'design', messages: [] }, tree: root, contained }) as never;

/** The agents file's text with these settings, as `writeAgentsFile` writes it. */
async function agentsText(root: string, settings: Partial<AgentsFile>): Promise<string> {
  await writeAgentsFile(root, {
    default: 'claude',
    work: {},
    level: 'guide',
    ...settings,
  } as never);
  return readFileSync(join(root, 'plan', 'agents.md'), 'utf8');
}

describe('only main’s committed agents file adds an agent, read verified', {
  timeout: 30_000,
}, () => {
  it('never counts a branch’s own agents file', async () => {
    const root = await product({ added: [] });
    git(root, 'checkout', '-q', '-b', 'C-001');
    await agentsText(root, { work: { design: 'copilot' }, added: ['copilot'] });
    commit(root, 'copilot added on the branch');
    const repo = await studioRepo(root);
    expect(repo).toBeDefined();
    expect((await verifiedAuthority(root, repo as never)).added).toEqual([]);
    await expect(openAcpTurn(turnOf(root), root, repo, () => {})).rejects.toThrow(/added on main/);
    git(root, 'checkout', '-q', 'main');
    git(root, 'merge', '-q', '--ff-only', 'C-001');
    expect((await verifiedAuthority(root, repo as never)).added).toEqual(['copilot']);
  });

  it('refuses a forged object on main that would add the agent, and says why', async () => {
    const root = await product({ added: [] });
    const repo = (await studioRepo(root)) as { top: string; gitDir: string };
    const forged = Buffer.from(await agentsText(root, { added: ['copilot'] }));
    git(root, 'checkout', '--', 'plan/agents.md');
    const id = git(root, 'rev-parse', 'main:plan/agents.md').trim();
    const loose = join(repo.gitDir, 'objects', id.slice(0, 2), id.slice(2));
    chmodSync(loose, 0o644);
    writeFileSync(
      loose,
      deflateSync(Buffer.concat([Buffer.from(`blob ${forged.length}\0`), forged])),
    );
    // A plain read is fooled: git never checks a loose object against its id.
    expect(git(root, 'show', 'main:plan/agents.md')).toContain('copilot');
    expect(await verifiedAuthority(root, repo)).toMatchObject({ added: [], unverified: true });
    await expect(openAcpTurn(turnOf(root), root, repo, () => {})).rejects.toThrow(
      /didn’t match its git objects/,
    );
  });
});

describe('an agent that may act without asking runs at most at Guide', { timeout: 30_000 }, () => {
  const config = (modeAsks: boolean, mode: string | null = 'ask') =>
    JSON.stringify({ config: { mode, modeAsks, model: null, effort: null, warnings: [] } });

  it.each([
    ['review', 'guide', 'review'],
    ['lead', 'lead', 'lead'],
    ['guide', 'guide', 'guide'],
    ['auto', 'guide', 'review'],
  ] as [Level, Level, Level][])(
    '%s: capped to %s until a mode asks, again once one may not; at most %s otherwise',
    async (level, capped, most) => {
      const root = await product({ level, added: ['copilot', 'cline'] });
      const repo = await studioRepo(root);
      const acp = await openAcpTurn(turnOf(root), root, repo, () => {});
      try {
        const notice = acpAdapter('copilot', acp.state).notice as (line: string) => string;
        expect(acp.level()).toBe(capped); // no config line yet: not known to ask
        notice(config(true));
        expect(acp.level()).toBe(most);
        expect(notice(config(false, null))).toContain('hasn’t said which mode');
        expect(acp.level()).toBe(capped);
        notice(config(true)); // a later line that asks: the cap stays for the turn
        expect(acp.level()).toBe(capped);
      } finally {
        acp.close();
      }
      const unreliable = await openAcpTurn(turnOf(root, 'cline'), root, repo, () => {});
      acpAdapter('cline', unreliable.state).notice?.(config(true));
      expect(unreliable.level()).toBe(capped);
      unreliable.close();
      const contained = await openAcpTurn(turnOf(root, 'cline', true), root, repo, () => {});
      acpAdapter('cline', contained.state).notice?.(config(false));
      expect(contained.level()).toBe(most);
      contained.close();
    },
  );
});

describe('main is held while an ACP turn runs', () => {
  let temp = '';
  let gitDir = '';
  beforeAll(() => {
    temp = mkdtempSync(join(process.cwd(), '.ape', 'acp-hold-'));
    gitDir = join(temp, '.git'); // the turn's key: the repository's common git folder
    mkdirSync(gitDir);
    mkdirSync(join(temp, 'plan'));
  });
  afterAll(() => rmSync(temp, { recursive: true, force: true }));
  const main = { all: new Map([['refs/heads/main', { sha: 'a', sym: '' }]]) };
  const note = () =>
    ({ studioWrote: vi.fn(), studioMoved: vi.fn(), refs: main }) as unknown as TurnNote;

  it('holds a merge until the turn ends, tells a save first, and passes on the studio’s writes', async () => {
    const hold = await holdMain(gitDir);
    const early = join(temp, 'plan', 'agents.md');
    noteStudioWrite(early, 'before the note');
    const seen = note();
    hold.noted(seen);
    noteStudioWrite(join(temp, 'b.json'), undefined);
    expect(seen.studioWrote).toHaveBeenNthCalledWith(1, early, Buffer.from('before the note'));
    expect(seen.studioWrote).toHaveBeenNthCalledWith(2, join(temp, 'b.json'), undefined);
    let merged = false;
    const merge = heldMainMove(gitDir, async () => {
      merged = true;
    });
    await new Promise((done) => setTimeout(done, 50));
    expect(merged).toBe(false);
    await toldMainMove(
      async () => gitDir,
      ['refs/heads/main', 'a', 'b'],
      async () => undefined,
    );
    expect(seen.studioMoved).toHaveBeenCalledWith('refs/heads/main', 'a', 'b');
    expect(pinnedMain(temp)).toBe('b'); // authority reads follow the studio's own move
    expect(pinnedMain(join(temp, 'plan'))).toBe('b'); // from any folder in the repository
    hold.close();
    await merge;
    expect(merged).toBe(true);
  });

  it('starts no turn while main moves', async () => {
    let release = () => {};
    const moving = heldMainMove(gitDir, () => new Promise<void>((done) => (release = done)));
    await new Promise((done) => setTimeout(done, 20));
    let opened = false;
    const opening = holdMain(gitDir).then((hold) => {
      opened = true;
      hold.close();
    });
    await new Promise((done) => setTimeout(done, 50));
    expect(opened).toBe(false);
    release();
    await Promise.all([moving, opening]);
    expect(opened).toBe(true);
  });
});

describe('the bridge’s lines', () => {
  it('ignores the record’s closing counts and any unknown kind', () => {
    const adapter = acpAdapter('copilot', {});
    const closed = { closed: { decisions: { kept: 1, dropped: 0 }, usage: 0 } };
    for (const line of [JSON.stringify(closed), '{"later":{"x":1}}', 'not json'])
      expect([parseAcpLine(line), adapter.notice?.(line)]).toEqual([[], undefined]);
  });
});

describe('stopping a bridge', () => {
  function child(closes: boolean) {
    const made = Object.assign(new EventEmitter(), {
      exitCode: null as number | null,
      signalCode: null,
      connected: true,
      pid: 1,
    }) as unknown as ChildProcess & { exitCode: number | null };
    const close = () => {
      if (!closes) return true;
      made.exitCode = 0;
      queueMicrotask(() => made.emit('close', 0));
      return true;
    };
    made.send = vi.fn(close) as never;
    made.kill = vi.fn(close) as never;
    return made;
  }

  it.each([
    ['win32', 'send', 'stop'],
    ['linux', 'kill', 'SIGTERM'],
  ] as const)(
    'on %s signals first and kills only what outlives the grace',
    async (platform, how, what) => {
      const quick = child(true);
      const kill = vi.fn();
      await stopAcp(quick, kill, { grace: 5_000, platform });
      expect(quick[how]).toHaveBeenCalledWith(what);
      expect(kill).not.toHaveBeenCalled();
      const stuck = child(false);
      await stopAcp(stuck, kill, { grace: 20, platform });
      expect(stuck[how]).toHaveBeenCalledWith(what);
      expect(kill).toHaveBeenCalledWith(stuck, true, true);
    },
  );
});

// The published CLI runs these two files (acp-bridge-path.ts); the SDK resolves from its own deps.
const built = fileURLToPath(new URL('../dist/commands/ui/chat/acp/bridge.js', import.meta.url));
const relay = new URL('../dist/commands/ui/chat/acp-stop-relay.js', import.meta.url);
const hasBuild = existsSync(built) && existsSync(relay);
if (!hasBuild)
  console.log(`The built bridge's test is skipped: no ${built}; build the package first.`);

describe('the built bridge', { timeout: 30_000 }, () => {
  it.runIf(hasBuild)('runs from dist, with its stop relay, against the fake agent', () => {
    const cwd = mkdtempSync(join(process.cwd(), '.ape', 'acp-built-'));
    try {
      const spec = join(cwd, 'spec.json');
      const base = { agent: 'fake', command: process.execPath, args: [fake, 'basic'], cwd };
      const rest = { root: cwd, session: null, images: [], mcp: null, channel: 'unused' };
      const more = { hidden: [], authMethod: null, minimumProtocol: 1 };
      writeFileSync(spec, JSON.stringify({ ...base, ...rest, ...more }));
      const result = spawnSync(process.execPath, ['--import', relay.href, built, spec], {
        cwd,
        input: 'Hello.',
        encoding: 'utf8',
        windowsHide: true,
        timeout: 25_000,
      });
      expect(result.status).toBe(0);
      const events = result.stdout.split('\n').flatMap(parseAcpLine);
      expect(events.at(-1)).toEqual({ kind: 'done', session: 'fake-session' });
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});

describe('authority while a turn runs, and after a check that could not finish', {
  timeout: 30_000,
}, () => {
  it('reads main at the commit the turn noted, never main by name', async () => {
    const root = await product({ level: 'guide' });
    const repo = (await studioRepo(root)) as { top: string; gitDir: string };
    const acp = await openAcpTurn(turnOf(root), root, repo, () => {});
    try {
      // The agent moves main by name to a commit that raises the level and sets a merge rule.
      await agentsText(root, { work: { design: 'copilot' }, added: ['copilot'], level: 'auto' });
      const rule = ['---', 'merge:', '  kind: one', '  of: [owner@example.test]', '---', ''];
      writeFileSync(join(root, 'plan', 'approvals.md'), rule.join('\n'));
      commit(root, 'level auto');
      expect(git(root, 'show', 'main:plan/agents.md')).toContain('level: auto');
      expect(committedLevel(root)).toBe('guide');
      expect((await verifiedAuthority(root, repo)).level).toBe('guide');
      expect((await agentLevels(root, true)).committed).toBe('guide');
      expect(String(await mainAgentsFile(root))).toContain('level: guide');
      expect(approvalRule(root, 'merge')).toBeUndefined();
    } finally {
      acp.close();
    }
    expect(committedLevel(root)).toBe('auto');
    expect(approvalRule(root, 'merge')).toBeDefined();
  });

  it('grants nothing after a check that could not finish, and says why', async () => {
    const root = await product({ level: 'auto', neverAsk: true });
    const repo = (await studioRepo(root)) as { top: string; gitDir: string };
    const acp = await openAcpTurn(turnOf(root), root, repo, () => {});
    acp.note.places[0] = { name: 'broken' } as never; // the check can't read this place
    const chat = { id: 'c1', messages: [] as { text?: string }[] };
    const settled = await settleAcp(
      { chat, acp } as never,
      { code: 0 } as { code: number; failed?: boolean },
    );
    expect(settled.failed).toBe(true);
    expect(chat.messages.map((m) => m.text).join(' ')).toContain('restart the studio');
    expect(await verifiedAuthority(root, repo)).toMatchObject({ added: [], blocked: true });
    expect(committedLevel(root)).toBe('guide');
    expect(await mainAgentsFile(root)).toBe('ABSENT');
    expect(() => approvalRule(root, 'prototype')).toThrow(/no approval counts/);
    await expect(openAcpTurn(turnOf(root), root, repo, () => {})).rejects.toThrow(
      /couldn’t finish/,
    );
  });

  it('blocks only the product whose check did not finish', async () => {
    const [blocked, other] = [await product(), await product()];
    blockAuthority(blocked);
    const repo = (await studioRepo(other)) as { top: string; gitDir: string };
    expect((await verifiedAuthority(other, repo)).added).toEqual(['copilot']);
  });
});

describe('the card for a mode change', () => {
  it.each([
    ['en', 'Switch to mode: bypassPermissions'],
    ['es', 'Cambiar al modo: bypassPermissions'],
  ])('names the mode (%s)', (locale, text) => {
    vi.stubEnv('LANG', locale);
    const call = { tool: 'mode', input: { mode: 'bypassPermissions' } };
    expect(askCard(call, { folder: process.cwd(), allowed: [] }).command).toBe(text);
    vi.unstubAllEnvs();
  });
});
