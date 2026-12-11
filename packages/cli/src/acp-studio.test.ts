import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { agentRow, type Chat } from '@buffcore/contracts/workbench';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { type AcpTurnState, acpAdapter } from './commands/ui/chat/acp-adapter.ts';
import { type AcpDecider, decideAcpCall } from './commands/ui/chat/acp-decide.ts';
import { acpCommand, openAcpTurn } from './commands/ui/chat/acp-launch.ts';
import { AGENT_DEFS, isAcpAgent } from './commands/ui/chat/defs.ts';
import { findAgents } from './commands/ui/chat/find.ts';
import { freshAgent } from './commands/ui/chat/fresh-codex.ts';
import { adapterFor } from './commands/ui/chat/turn-input.ts';
import type { Start } from './commands/ui/runner.ts';

const temp = mkdtempSync(join(tmpdir(), 'acp-studio-'));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

function fakeStart(reply: (bin: string) => { output?: string; missing?: boolean }) {
  return vi.fn<Start>((spec) => {
    const child = new EventEmitter() as ChildProcess;
    const stdout = new PassThrough();
    Object.assign(child, { stdout, stderr: new PassThrough(), exitCode: null });
    queueMicrotask(() => {
      const result = reply(spec.args[1] as string);
      if (result.missing)
        return void child.emit('error', Object.assign(new Error('x'), { code: 'ENOENT' }));
      stdout.end(result.output ?? '');
      child.emit('close', 0);
    });
    return child;
  });
}

describe('ACP agents in the studio', () => {
  it('defines twenty agents: the direct three keep their turn, every other runs over ACP', () => {
    expect(AGENT_DEFS).toHaveLength(20);
    expect(AGENT_DEFS.slice(0, 3).map((def) => [def.id, !!def.turn, !!def.acp])).toEqual([
      ['claude', true, false],
      ['codex', true, false],
      ['opencode', true, false],
    ]);
    for (const def of AGENT_DEFS.slice(3)) {
      expect(def).toMatchObject({ acp: true, status: null, version: ['--version'] });
      expect(adapterFor(def.id)?.buildArgs({} as never)).toEqual([]);
    }
  });

  it('detects an ACP agent as ready, missing, old, or missing on a system it skips', async () => {
    const copilot = agentRow('copilot');
    const kiro = AGENT_DEFS.find((def) => def.os) as (typeof AGENT_DEFS)[number];
    const state = async (reply: Parameters<typeof fakeStart>[0], platform: NodeJS.Platform) =>
      Object.fromEntries(
        (await findAgents(fakeStart(reply), temp, platform)).map((a) => [a.id, a.state]),
      );
    const ready = await state(() => ({ output: '' }), 'linux');
    expect(ready.copilot).toBe('ready');
    expect(ready[kiro.id]).toBe('ready');
    expect((await state(() => ({ missing: true }), 'linux')).copilot).toBe('missing');
    expect((await state(() => ({ output: '0.0.1' }), 'linux')).copilot).toBe('old');
    expect((await state(() => ({ output: copilot.minimum ?? '' }), 'linux')).copilot).toBe('ready');
    const skipped = AGENT_DEFS.find((def) => def.os && !def.os.includes('win32'));
    if (skipped) expect((await state(() => ({ output: '' }), 'win32'))[skipped.id]).toBe('missing');
  });

  it('runs no fresh read-only turn with an ACP agent', () => {
    for (const def of AGENT_DEFS.filter((d) => d.acp)) expect(freshAgent(def.id)).toBe(false);
  });

  it('refuses a turn when no repository was found at studio start, before anything starts', async () => {
    const run = { chat: { agent: 'copilot', work: 'design', messages: [] }, tree: temp } as never;
    await expect(openAcpTurn(run, temp, undefined, () => {})).rejects.toThrow(/note/);
  });
});

describe('the ACP config line', () => {
  const config = (modeAsks: boolean) =>
    JSON.stringify({
      config: {
        mode: 'yolo',
        modeAsks,
        unknownMode: 'yolo',
        model: null,
        effort: null,
        warnings: [],
      },
    });

  it('caps the turn once a mode may not ask, and names the mode', () => {
    const state: AcpTurnState = {};
    const line = acpAdapter('copilot', state).notice?.(config(false));
    expect(state.mayAct).toBe(true);
    expect(line).toContain('yolo');
  });

  it('leaves a mode that asks uncapped, and keeps reported usage', () => {
    const state: AcpTurnState = {};
    const adapter = acpAdapter('copilot', state);
    adapter.notice?.(config(true));
    expect(state.mayAct).toBeUndefined();
    expect(state.usage).toBeUndefined();
    expect(adapter.notice?.(JSON.stringify({ usage: { used: 10, size: 100 } }))).toContain('10');
    expect(state.usage).toEqual({ used: 10, size: 100 });
  });
});

describe('the studio decides each ACP call', () => {
  const chat = { id: 'c1', work: 'design', messages: [] } as unknown as Chat;
  const decider = (over: Partial<AcpDecider> = {}): AcpDecider => ({
    work: 'design',
    root: temp,
    folder: temp,
    level: 'guide',
    neverAsk: false,
    capped: () => false,
    ask: { chat, folder: temp, allowed: [], save: () => {} },
    closed: new AbortController().signal,
    fail: vi.fn(),
    wait: 50,
    ...over,
  });

  it('allows an edit inside the work scope without a card', async () => {
    const d = decider();
    const answer = await decideAcpCall(
      { tool: 'Edit', input: { file_path: join(temp, 'a.ts') } },
      d,
    );
    expect(answer).toEqual({ allow: true });
    expect(chat.asking).toBeUndefined();
  });

  it.each(['.gemini/settings.json', '.agents/x.md', '.opencode/a.json', '.claude/settings.json'])(
    'refuses a write to %s outside the change worktrees, never on the card',
    async (path) => {
      const answer = await decideAcpCall(
        { tool: 'Edit', input: { file_path: join(temp, path) } },
        decider(),
      );
      expect(answer.allow).toBe(false);
      expect(chat.asking).toBeUndefined();
    },
  );

  it('rejects a call outside the rules on Autopilot with Never ask, without a card', async () => {
    const d = decider({ level: 'auto', neverAsk: true });
    const answer = await decideAcpCall({ tool: 'unknown', input: { kind: 'other' } }, d);
    expect(answer.allow).toBe(false);
    expect(chat.asking).toBeUndefined();
    const question = await decideAcpCall({ tool: 'question', input: {}, excerpt: 'Which?' }, d);
    expect(question.allow).toBe(false);
    expect(d.fail).toHaveBeenCalled();
  });

  it.each([
    ['a question', { tool: 'question', input: {}, excerpt: 'Which file?' }],
    ['a mode change', { tool: 'mode', input: { mode: 'yolo' } }],
  ])('puts %s on the card; no answer means reject', async (_, call) => {
    let shown: Chat['asking'];
    const d = decider({
      ask: { chat, folder: temp, allowed: [], save: () => (shown ??= chat.asking) },
    });
    const answer = await decideAcpCall(call, d);
    expect(shown?.command).toMatch(/Which file\?|yolo/);
    expect(answer.allow).toBe(false);
  });

  it('shows the card on Autopilot once the turn is capped at Guide', async () => {
    let shown = false;
    const d = decider({
      level: 'auto',
      neverAsk: true,
      capped: () => true,
      ask: { chat, folder: temp, allowed: [], save: () => (shown ||= !!chat.asking) },
    });
    await decideAcpCall({ tool: 'unknown', input: { kind: 'other' } }, d);
    expect(shown).toBe(true);
  });
});

describe.runIf(process.platform === 'win32')('an npm .cmd shim', () => {
  it('runs the program the shim names, or refuses a shim it cannot read', () => {
    const bin = join(temp, 'bin');
    mkdirSync(join(temp, 'product'), { recursive: true });
    mkdirSync(join(bin, 'real'), { recursive: true });
    writeFileSync(join(bin, 'real', 'copilot.exe'), '');
    writeFileSync(join(bin, 'copilot.cmd'), '@"%dp0%\\real\\copilot.exe" %*\r\n');
    const row = agentRow('copilot');
    const found = acpCommand(row, join(temp, 'product'), { PATH: bin }, 'win32');
    expect(found.command.toLowerCase()).toContain('copilot.exe');
    expect(found.args).toEqual(row.acp);
    writeFileSync(join(bin, 'copilot.cmd'), 'something else\r\n');
    expect(() => acpCommand(row, join(temp, 'product'), { PATH: bin }, 'win32')).toThrow();
    expect(isAcpAgent('copilot')).toBe(true);
  });
});
