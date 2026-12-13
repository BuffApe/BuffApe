// C10's MCP side: the two report tools (a send only of a draft this run saved), `mcp_tool_used`
// for every tool exactly while sharing is on, the cue, and no MCP door to the consent commands.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MCP_TOOLS as EVENT_TOOLS } from '@buffcore/analytics';
import type { ReportDraft, ReportInput } from '@buffcore/contracts/workbench';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  appRanCue,
  communityCue,
  cueDue,
  inventoryCue,
  withCommunityCue,
} from './commands/community-cue.ts';
import { MCP_TOOLS } from './commands/mcp.ts';
import { COMMAND_TOOLS } from './commands/mcp-commands.ts';
import { reportTools } from './commands/mcp-report.ts';
import { trackTools } from './commands/mcp-usage.ts';
import { usageAnswer } from './commands/usage.ts';
import { defaultState, readState, stateFile, updateState } from './community-state.ts';
import type { ReportApi } from './report/types.ts';
import { TEST_CONFIG_HOME } from './test/port-claims-setup.ts';
import { resetUsageSender } from './usage.ts';
import { readLog } from './usage-log.ts';

let home = '';
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'ape-mcp-agent-path-'));
  vi.stubEnv('APE_CONFIG_HOME', home);
  vi.stubEnv('APE_COMMUNITY_URL', 'http://127.0.0.1:9');
  for (const name of ['CI', 'DO_NOT_TRACK', 'APE_USAGE', 'APE_SURFACE']) vi.stubEnv(name, '');
  return () => rmSync(home, { recursive: true, force: true });
});
afterEach(() => {
  vi.unstubAllEnvs();
  resetUsageSender();
});

/** A fake of C9's two functions: counts what reached "the network". */
function fakeApi(answers: ('sent' | 'waiting')[] = []) {
  const sent: string[] = [];
  let n = 0;
  const api: ReportApi = {
    draftReport: async (input: ReportInput) =>
      ({
        id: `d${++n}`,
        at: new Date(0).toISOString(),
        kind: input.kind,
        what: input.what,
        details: [],
        file: `.ape/reports/d${n}.json`,
      }) satisfies ReportDraft,
    sendReport: async (id) => {
      sent.push(id);
      if (answers.shift() === 'waiting')
        return { state: 'waiting', file: `.ape/reports/${id}.json`, why: 'offline' };
      return { state: 'sent', number: `R-${sent.length}`, githubUrl: null };
    },
  };
  return { api, sent };
}

async function connect(api: ReportApi, env: NodeJS.ProcessEnv = {}) {
  const server = new McpServer({ name: 'ape-test', version: '0' });
  trackTools(server);
  reportTools(server, home, api, env);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'agent', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[])[0]?.text ?? '';
    return { error: Boolean(result.isError), text };
  };
  return { client, call };
}

/** A small seeded random, so a failure repeats. */
function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    return s / 2 ** 31;
  };
}

describe('report_draft and report_send', () => {
  it('send only a draft this run saved, once it is sent', async () => {
    const { api, sent } = fakeApi();
    const { client, call } = await connect(api);
    const { tools } = await client.listTools();
    const send = tools.find((t) => t.name === 'report_send');
    expect(send?.annotations).toMatchObject({ destructiveHint: true });
    expect(send?._meta).toEqual({ 'anthropic/requiresUserInteraction': true });

    expect((await call('report_send', { id: 'd1' })).error).toBe(true);
    const draft = JSON.parse((await call('report_draft', { kind: 'broke', what: 'x' })).text);
    expect(draft.id).toBe('d1');
    expect(sent).toEqual([]);
    expect((await call('report_send', { id: 'd1' })).text).toContain('R-1');
    expect((await call('report_send', { id: 'd1' })).error).toBe(true);
    expect(sent).toEqual(['d1']);
  });

  it('property: any sequence of calls without report_draft never reaches the network', async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const next = random(seed);
      const { api, sent } = fakeApi();
      const { call } = await connect(api);
      const ids = ['d1', 'd2', '', '../d1', 'R-1', '.ape/reports/d1.json', 'd1 ', 'D1'];
      for (let i = 0; i < 12; i++) {
        const id = ids[Math.floor(next() * ids.length)] as string;
        const answer = await call('report_send', { id });
        expect(answer.error).toBe(true);
      }
      expect(sent).toEqual([]);
    }
  });

  it('property: after drafts, only their own ids are sent, each once', async () => {
    for (let seed = 1; seed <= 20; seed++) {
      const next = random(seed);
      const { api, sent } = fakeApi();
      const { call } = await connect(api);
      const drafted: string[] = [];
      for (let i = 0; i < 15; i++) {
        if (next() < 0.3) {
          drafted.push(
            JSON.parse((await call('report_draft', { kind: 'broke', what: 'w' })).text).id,
          );
        } else {
          const id = `d${1 + Math.floor(next() * 6)}`;
          await call('report_send', { id });
        }
      }
      for (const id of sent) expect(drafted).toContain(id);
      expect(new Set(sent).size).toBe(sent.length);
    }
  });

  it('keep a waiting draft for a later send through the same check, and never send twice', async () => {
    const { api, sent } = fakeApi(['waiting', 'sent']);
    const { call } = await connect(api);
    const { id } = JSON.parse((await call('report_draft', { kind: 'broke', what: 'x' })).text);
    expect(JSON.parse((await call('report_send', { id })).text).state).toBe('waiting');
    expect(JSON.parse((await call('report_send', { id })).text).state).toBe('sent');
    expect((await call('report_send', { id })).error).toBe(true);
    expect((await call('report_send', { id: 'd9' })).error).toBe(true);
    expect(sent).toEqual([id, id]);
  });

  it("refuse both in a studio agent's turn, before anything is drafted or sent", async () => {
    const { api, sent } = fakeApi();
    const draft = vi.spyOn(api, 'draftReport');
    const { call } = await connect(api, { APE_AGENT_TURN: '1' });
    const drafted = await call('report_draft', { kind: 'broke', what: 'x' });
    expect(drafted.error).toBe(true);
    expect(drafted.text).toContain('flag');
    expect((await call('report_send', { id: 'd1' })).error).toBe(true);
    expect(draft).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it("is wired to report/index.ts's draft and send", async () => {
    const { reportApi } = await import('./report/index.ts');
    const { draftReport, sendReport } = await import('./report/index.ts');
    expect(reportApi).toEqual({ draftReport, sendReport });
  });
});

describe('mcp_tool_used', () => {
  it("lists every tool of ape mcp in the event list's tools", () => {
    expect([...EVENT_TOOLS].sort()).toEqual([...MCP_TOOLS].sort());
  });

  it.each(['on', 'off'] as const)(
    'is recorded for every tool exactly while sharing is %s',
    async (answer) => {
      usageAnswer(answer, { home, print: () => {} });
      const server = new McpServer({ name: 'ape-test', version: '0' });
      trackTools(server);
      for (const [i, name] of MCP_TOOLS.entries())
        server.registerTool(name, { description: name }, async () => ({
          content: [{ type: 'text' as const, text: '' }],
          ...(i % 2 ? { isError: true } : {}),
        }));
      const [a, b] = InMemoryTransport.createLinkedPair();
      const client = new Client({ name: 'agent', version: '0' });
      await Promise.all([server.connect(a), client.connect(b)]);
      for (const name of MCP_TOOLS) await client.callTool({ name, arguments: {} });
      const used = readLog(home).filter((e) => e.name === 'mcp_tool_used');
      if (answer === 'off') return expect(used).toEqual([]);
      expect(used.map((e) => e.props)).toEqual(
        MCP_TOOLS.map((tool, i) => ({ surface: 'agent', tool, ok: i % 2 === 0 })),
      );
    },
  );
});

describe('the consent commands', () => {
  it('have no MCP tool: usage, letter, star and report send run only as commands', () => {
    for (const name of MCP_TOOLS) expect(name).not.toMatch(/usage|letter|star/);
    const words = new Set(['usage', 'letter', 'star', 'report']);
    const samples: Record<string, unknown> = {
      work: 'build',
      id: 'x',
      scene: 'a',
      change: 'c',
      against: 'main',
      destination: 'd',
      version: 'v1',
      from: 'a',
      to: 'b',
    };
    for (const [name, tool] of Object.entries(COMMAND_TOOLS)) {
      const first = tool.args(samples)[0];
      expect(words.has(String(first)), name).toBe(false);
    }
  });
});

describe('the cue', () => {
  it('is due after an app ran, until all three questions have an answer', () => {
    const state = defaultState();
    expect(cueDue(state)).toBe(false);
    state.appRan = new Date(0).toISOString();
    expect(cueDue(state)).toBe(true);
    Object.assign(state, { usage: 'off', letter: 'declined' });
    expect(cueDue(state)).toBe(true);
    state.star = 'done';
    expect(cueDue(state)).toBe(false);
    expect(cueDue({ ...defaultState(), firstWin: new Date(0).toISOString() })).toBe(true);
  });

  it('records the first run once and gives the line, in the catalogs', () => {
    expect(communityCue(home)).toBeNull();
    const first = new Date(1000);
    expect(appRanCue(home, first)).toMatch(/ape usage sample/);
    appRanCue(home, new Date(2000));
    expect(readState(home).appRan).toBe(first.toISOString());
    updateState((s) => Object.assign(s, { usage: 'on', letter: 'sent', star: 'declined' }), home);
    expect(appRanCue(home)).toBeNull();
    vi.stubEnv('LANG', 'es_ES.UTF-8');
    updateState((s) => Object.assign(s, { star: null }), home);
    expect(communityCue(home)).toMatch(/preguntas opcionales/);
  });

  it("rides app_inventory as communityCue, never when the app won't start", () => {
    expect(withCommunityCue({ problem: null }, 'cue')).toEqual({
      problem: null,
      communityCue: 'cue',
    });
    expect(withCommunityCue({ problem: 'broken' }, 'cue')).toEqual({ problem: 'broken' });
    expect(withCommunityCue({ problem: null }, null)).toEqual({ problem: null });
  });
});

describe('the cue in app_inventory', () => {
  it('rides the first answer whose app starts, once per run', () => {
    appRanCue(home);
    const cue = inventoryCue(home);
    expect(cue({ problem: 'broken' })).toEqual({ problem: 'broken' });
    expect(cue({ problem: null })).toHaveProperty('communityCue');
    expect(cue({ problem: null })).toEqual({ problem: null });
    expect(inventoryCue(home)({ problem: null })).toHaveProperty('communityCue');
  });
});

describe("the tests' config folder", () => {
  it('is a temporary one even when every APE_ variable is cleared', () => {
    vi.stubEnv('APE_CONFIG_HOME', undefined);
    expect(stateFile().startsWith(TEST_CONFIG_HOME)).toBe(true);
    expect(TEST_CONFIG_HOME.startsWith(tmpdir())).toBe(true);
  });
});
