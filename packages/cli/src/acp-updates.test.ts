import { join, resolve } from 'node:path';
import type { SessionUpdate, ToolKind } from '@agentclientprotocol/sdk';
import { describe, expect, it } from 'vitest';
import type { BridgeLine } from './commands/ui/chat/acp/lines.ts';
import { readSpec } from './commands/ui/chat/acp/spec.ts';
import { createUpdates, verbOf } from './commands/ui/chat/acp/updates.ts';

const cwd = resolve('acp-project');

function run(updates: SessionUpdate[]): BridgeLine[] {
  const lines: BridgeLine[] = [];
  const out = createUpdates(cwd, (line) => lines.push(line));
  for (const update of updates) out.update(update);
  out.flush();
  return lines;
}
const chunk = (text: string): SessionUpdate => ({
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'text', text },
});

describe('ACP updates as bridge lines', () => {
  it('joins text chunks and writes them before any other line and at the end', () => {
    const lines = run([
      chunk('Hello, '),
      { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thinking' } },
      chunk('world.'),
      { sessionUpdate: 'plan', entries: [] },
      { sessionUpdate: 'current_mode_update', currentModeId: 'x' },
      { sessionUpdate: 'available_commands_update', availableCommands: [] },
      { sessionUpdate: 'session_info_update', title: 'T' },
      { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Look', kind: 'search' },
      chunk('Done.'),
    ] as SessionUpdate[]);
    expect(lines).toEqual([
      { text: 'Hello, world.' },
      { tool: { id: 't1', name: 'Look', verb: 'search', targets: [] } },
      { text: 'Done.' },
    ]);
  });

  it('gives each tool kind its verb', () => {
    const kinds: [ToolKind | undefined, string][] = [
      ['read', 'read'],
      ['edit', 'edit'],
      ['delete', 'write'],
      ['move', 'write'],
      ['search', 'search'],
      ['execute', 'ran'],
      ['think', 'other'],
      ['fetch', 'fetch'],
      ['switch_mode', 'other'],
      ['other', 'other'],
      [undefined, 'other'],
    ];
    for (const [kind, verb] of kinds) expect(verbOf(kind)).toBe(verb);
  });

  it('names targets from locations, relative inside the folder', () => {
    const outside = resolve('elsewhere', 'x.ts');
    const [line] = run([
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'r1',
        title: 'Read two',
        kind: 'read',
        locations: [{ path: join(cwd, 'src', 'a.ts') }, { path: outside }],
      },
    ]);
    expect(line).toEqual({
      tool: { id: 'r1', name: 'Read two', verb: 'read', targets: ['src/a.ts', outside] },
    });
  });

  it('gives a file for a completed diff and for a completed edit, once each', () => {
    const lines = run([
      { sessionUpdate: 'tool_call', toolCallId: 'e1', title: 'Edit', kind: 'edit' },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'e1',
        status: 'completed',
        content: [{ type: 'diff', path: join(cwd, 'a.txt'), newText: 'x' }],
      },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'e1',
        status: 'completed',
        content: [{ type: 'diff', path: join(cwd, 'a.txt'), newText: 'x' }],
      },
      { sessionUpdate: 'tool_call', toolCallId: 'e2', title: 'Edit b', kind: 'edit' },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'e2',
        status: 'completed',
        locations: [{ path: join(cwd, 'b.txt') }],
      },
      { sessionUpdate: 'tool_call', toolCallId: 'r1', title: 'Read', kind: 'read' },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'r1',
        status: 'completed',
        locations: [{ path: join(cwd, 'c.txt') }],
      },
    ]);
    expect(lines.filter((line) => 'file' in line)).toEqual([{ file: 'a.txt' }, { file: 'b.txt' }]);
  });

  it('gives refused for a failed call, and nothing for one still running', () => {
    const lines = run([
      { sessionUpdate: 'tool_call_update', toolCallId: 'x1', status: 'in_progress' },
      { sessionUpdate: 'tool_call_update', toolCallId: 'x1', status: 'failed' },
    ]);
    expect(lines).toEqual([{ refused: 'x1' }]);
  });
});

describe('the launch spec', () => {
  const spec = {
    agent: 'fake',
    command: 'node',
    args: ['agent.js'],
    cwd: '/p',
    root: '/p',
    session: null,
    images: [{ path: '/p/i.png', type: 'image/png' }],
    mcp: { name: 'ape', command: 'node', args: ['mcp.js'] },
    channel: 'pipe',
    hidden: ['.env'],
    authMethod: null,
    minimumProtocol: 1,
  };

  const later = {
    history: null,
    mode: 'ask',
    model: null,
    effort: null,
    keys: [],
    env: {},
    limits: { startup: 120_000, setup: 60_000, turn: null, silence: 600_000 },
    record: null,
  };

  it('reads a whole spec, with defaults for the fields added later', () => {
    expect(readSpec(JSON.stringify(spec))).toEqual({ ...spec, ...later });
    const full = {
      ...spec,
      ...later,
      history: 'h',
      mode: 'plan',
      model: 'm',
      effort: 'high',
      keys: ['K'],
      env: { A: '1' },
      limits: { startup: 1, setup: 2, turn: 3, silence: null },
      record: '/r.jsonl',
    };
    expect(readSpec(JSON.stringify(full))).toEqual(full);
    expect(readSpec(JSON.stringify({ ...spec, limits: { turn: 5 } }))?.limits).toEqual({
      ...later.limits,
      turn: 5,
    });
  });

  it('refuses anything malformed', () => {
    const bad: unknown[] = [
      { ...spec, command: '' },
      { ...spec, args: [1] },
      { ...spec, session: 3 },
      { ...spec, images: [{ path: '/p/i.gif', type: 'image/gif' }] },
      { ...spec, mcp: { name: 'ape' } },
      { ...spec, hidden: '.env' },
      { ...spec, minimumProtocol: 1.5 },
      { ...spec, channel: undefined },
      { ...spec, mode: 'yolo' },
      { ...spec, keys: 'K' },
      { ...spec, env: { A: 1 } },
      { ...spec, limits: { silence: -1 } },
      { ...spec, limits: 5 },
      { ...spec, history: 3 },
      { ...spec, record: '' },
      [],
    ];
    for (const value of bad) expect(readSpec(JSON.stringify(value))).toBeNull();
    expect(readSpec('not json')).toBeNull();
  });
});
