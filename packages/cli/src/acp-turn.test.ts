import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { cleanUp, folder, turn } from './test/acp-turn-helper.ts';

/** The fake agent's tool line that says it is in its prompt. */
const working = (line: Record<string, unknown>) =>
  (line.tool as { id?: string } | undefined)?.id === 'w1';

afterAll(cleanUp);

describe('an ACP turn', { timeout: 30_000 }, () => {
  it('writes the config, reply, tools, files (from the call, by id) and refusals, and ends done', async () => {
    const { code, lines, cwd, log } = await turn({ scenario: 'basic' });
    expect(lines).toEqual([
      { config: { mode: null, modeAsks: false, model: null, effort: null, warnings: [] } },
      { text: 'Hello, world.' },
      { tool: { id: 'r1', name: 'Read readme.md', verb: 'read', targets: ['readme.md'] } },
      { tool: { id: 'e1', name: 'Edit a.txt', verb: 'edit', targets: ['a.txt'] } },
      { file: 'a.txt' },
      { tool: { id: 'x1', name: 'Run it', verb: 'ran', targets: [] } },
      { refused: 'x1' },
      { text: 'Done.' },
      { done: { session: 'fake-session' } },
    ]);
    expect(code).toBe(0);
    expect(readFileSync(join(cwd, 'a.txt'), 'utf8')).toBe('new\n');
    const init = log.find((entry) => entry.method === 'initialize')?.params ?? {};
    expect(init.protocolVersion).toBe(1);
    expect(init.clientInfo).toMatchObject({ name: 'ape' });
    const capabilities = init.clientCapabilities as Record<string, unknown>;
    expect(capabilities.terminal ?? false).toBe(false);
    expect(Object.values((capabilities.fs as object) ?? {}).some(Boolean)).toBe(false);
    expect(log.map((entry) => entry.method)).toEqual([
      'initialize',
      'session/new',
      'session/prompt',
    ]);
  });

  it('passes the ape MCP server as a stdio server', async () => {
    const mcp = { name: 'ape', command: 'node', args: ['mcp.js'] };
    const { log } = await turn({ scenario: 'basic', spec: { mcp } });
    expect(log[1]?.params.mcpServers).toEqual([
      { ...mcp, env: [{ name: 'APE_AGENT_TURN', value: '1' }] },
    ]);
  });

  it('edits only when the studio allows', async () => {
    const allowed = await turn({ scenario: 'permission', answer: async () => ({ allow: true }) });
    expect(allowed.body[0]).toEqual({ text: 'outcome:once' });
    expect(readFileSync(join(allowed.cwd, 'marker.txt'), 'utf8')).toBe('allowed\n');
    const notes = join(allowed.cwd, 'notes.txt');
    expect(allowed.calls).toEqual([{ tool: 'Edit', input: { file_path: notes, paths: [notes] } }]);
    const denied = await turn({ scenario: 'permission', answer: async () => ({ allow: false }) });
    expect(denied.body[0]).toEqual({ text: 'outcome:no' });
    expect(existsSync(join(denied.cwd, 'marker.txt'))).toBe(false);
  });

  it('refuses a hidden path without a card', async () => {
    const { body, calls } = await turn({
      scenario: 'hidden',
      answer: async () => ({ allow: true }),
    });
    expect(body[0]).toEqual({ text: 'outcome:no' });
    expect(calls).toEqual([]);
  });

  it('refuses a request that names its file only by id, from what its tool_call announced', async () => {
    const { body, calls, cwd } = await turn({
      scenario: 'byid',
      answer: async () => ({ allow: true }),
    });
    expect(body).toContainEqual({ text: 'outcome:no' });
    expect(calls).toEqual([]);
    expect(existsSync(join(cwd, 'marker.txt'))).toBe(false);
  });

  it('asks for a command as the shell runs it, a list joined', async () => {
    const shell = process.platform === 'win32' ? 'PowerShell' : 'Bash';
    expect((await turn({ scenario: 'execute' })).calls).toEqual([
      { tool: shell, input: { command: 'echo hi' } },
    ]);
    expect((await turn({ scenario: 'execlist' })).calls).toEqual([
      { tool: shell, input: { command: "bash -lc 'cat notes.txt'" } },
    ]);
  });

  it('sends a refusal reason back once in the same session, and streams its answer', async () => {
    const { body, log, code } = await turn({
      scenario: 'reason',
      answer: async () => ({ allow: false, message: 'notes.txt is outside this task' }),
    });
    expect(code).toBe(0);
    const prompts = log.filter((entry) => entry.method === 'session/prompt');
    expect(prompts).toHaveLength(2);
    expect(prompts[1]?.params.sessionId).toBe('fake-session');
    const followUp = body.find((line) => String(line.text).startsWith('followup:'));
    expect(String(followUp?.text)).toContain('notes.txt is outside this task');
  });

  it('writes usage as numbers only', async () => {
    const { body } = await turn({ scenario: 'usage' });
    expect(body[0]).toEqual({ usage: { used: 1200, size: 200000, cost: 0.25 } });
  });

  it('sends session/cancel on a stop and ends cancelled', async () => {
    const { code, lines, cwd, log, ms } = await turn({ scenario: 'slow', stopOn: working });
    expect(log.map((entry) => entry.method)).toContain('session/cancel');
    expect(existsSync(join(cwd, 'cancelled.txt'))).toBe(true);
    expect(lines.at(-1)).toEqual({ fail: 'cancelled' });
    expect(code).toBe(1);
    expect(ms).toBeLessThan(3000);
  });

  it('ends an agent that ignores the cancel after the grace', async () => {
    const { code, lines, log } = await turn({ scenario: 'hang', stopOn: working });
    expect(log.map((entry) => entry.method)).toContain('session/cancel');
    expect(lines.at(-1)).toEqual({ fail: 'cancelled' });
    expect(code).toBe(1);
  });

  it('fails as timeout after a silence limit and a turn limit', async () => {
    const silent = await turn({
      scenario: 'hang',
      spec: { limits: { startup: null, setup: null, turn: null, silence: 400 } },
    });
    expect(silent.lines.at(-1)).toEqual({ fail: 'timeout' });
    const long = await turn({
      scenario: 'hang',
      spec: { limits: { startup: null, setup: null, turn: 400, silence: null } },
    });
    expect(long.lines.at(-1)).toEqual({ fail: 'timeout' });
    expect(long.log.map((entry) => entry.method)).toContain('session/cancel');
  });

  it('fails as old below the minimum protocol', async () => {
    const { code, lines, log } = await turn({ scenario: 'old' });
    expect(lines).toEqual([{ fail: 'old' }]);
    expect(code).toBe(1);
    expect(log.map((entry) => entry.method)).toEqual(['initialize']);
  });

  it('fails as crashed when the agent exits mid-prompt', async () => {
    const { code, lines } = await turn({ scenario: 'crash' });
    expect(lines.at(-1)).toEqual({ fail: 'crashed' });
    expect(code).not.toBe(0);
  });

  it('sends images only when the agent takes them', async () => {
    const path = join(folder('images'), 'shot.png');
    writeFileSync(path, Buffer.from([137, 80, 78, 71]));
    const images = [{ path, type: 'image/png' as const }];
    const taken = await turn({ scenario: 'image', spec: { images } });
    expect(taken.body).toEqual([{ text: 'images:1' }, { done: { session: 'fake-session' } }]);
    const prompt = taken.log.find((entry) => entry.method === 'session/prompt')?.params;
    expect(prompt?.prompt).toContainEqual({
      type: 'image',
      mimeType: 'image/png',
      data: Buffer.from([137, 80, 78, 71]).toString('base64'),
    });
    const left = await turn({ scenario: 'noimage', spec: { images } });
    expect(left.body).toEqual([
      { notice: 'noImages' },
      { text: 'images:0' },
      { done: { session: 'fake-session' } },
    ]);
  });
});
