import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pathText } from './commands/ui/chat/detail.ts';
import { limitText } from './commands/ui/chat/limit-text.ts';
import { claudeAdapter } from './commands/ui/chat/parse-claude.ts';
import { codexAdapter } from './commands/ui/chat/parse-codex.ts';
import { opencodeAdapter } from './commands/ui/chat/parse-opencode.ts';
import type { ChatAdapter } from './commands/ui/chat/prompt.ts';
import { endTurn } from './commands/ui/chat/recorded-turn.ts';
import type { ChatStore } from './commands/ui/chat/store.ts';
import { watchTurn } from './commands/ui/chat/stream.ts';
import { refusalText } from './commands/ui/chat/stream-text.ts';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
const folder = resolve('.ape/u11-product');
const fresh = (): Chat => ({
  id: 'lines',
  title: 'plan',
  work: 'loop',
  page: 'plan',
  agent: 'claude',
  state: 'running',
  messages: [],
});
const factories = { claude: claudeAdapter, codex: codexAdapter, opencode: opencodeAdapter };
const windowsProof: unknown[] = readFileSync(
  new URL('./fixtures/chat/u11-windows-lines.jsonl', import.meta.url),
  'utf8',
)
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
type Agent = keyof typeof factories;

function fixture(agent: Agent, name: string, input: Record<string, unknown>, id = 'call-1') {
  if (agent === 'claude')
    return { type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } };
  if (agent === 'codex')
    return {
      type: 'item.started',
      item: {
        id,
        type: name === 'command_execution' ? name : 'mcp_tool_call',
        tool: name,
        command: input.command,
        arguments: input,
      },
    };
  return {
    type: 'tool_use',
    part: { callID: id, tool: name, state: { status: 'completed', input } },
  };
}

function replay(
  adapter: ChatAdapter,
  events: unknown[],
  chat = fresh(),
  cwd = folder,
  onEnd: () => void = vi.fn(),
) {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  const store = { raw: vi.fn(), checkpoint: vi.fn() } as unknown as ChatStore;
  watchTurn(child, adapter, chat, store, () => false, onEnd, cwd);
  const bytes = Buffer.from(events.map((event) => JSON.stringify(event)).join('\n'));
  // A final line without LF and arbitrary byte boundaries exercise the actual stream.
  for (let i = 0; i < bytes.length; i += 7) child.stdout?.emit('data', bytes.subarray(i, i + 7));
  child.emit('close', 0);
  return chat;
}

async function completedReplay(
  adapter: ChatAdapter,
  events: unknown[],
  chat = fresh(),
  cwd = folder,
) {
  let complete!: () => void;
  const completed = new Promise<void>((resolve) => {
    complete = resolve;
  });
  replay(adapter, events, chat, cwd, complete);
  await completed;
  return chat;
}

const verbs = [
  ['Read', 'read', { file_path: 'src/example.ts' }, 'src/example.ts'],
  ['Edit', 'edit', { file_path: 'src/example.ts' }, 'src/example.ts'],
  ['Write', 'write', { file_path: 'src/example.ts' }, 'src/example.ts'],
  ['Grep', 'search', { pattern: 'NoteCard', path: '/ignored' }, 'NoteCard'],
  ['Bash', 'ran', { command: 'pnpm test --run' }, 'pnpm test --run'],
  ['custom_tool', 'other', { path: 'ignored' }, 'custom_tool'],
] as const;

describe.each(Object.keys(factories) as Agent[])('%s tool fixture lines', (agent) => {
  it.each(verbs)('maps %s to %s', (name, verb, input, target) => {
    const callName = agent === 'codex' && name === 'Bash' ? 'command_execution' : name;
    const chat = replay(factories[agent](), [fixture(agent, callName, input)]);
    expect(chat.messages).toHaveLength(1);
    expect(chat.messages[0]?.tool).toEqual({ verb, targets: [target] });
    expect(chat.messages[0]?.text).toContain(target);
    expect(chat.messages[0]?.from).toBe('system');
  });

  it('makes absolute paths relative to the product', () => {
    const chat = replay(factories[agent](), [
      fixture(agent, 'Read', { file_path: join(folder, 'src/example.ts') }),
    ]);
    expect(chat.messages[0]?.tool).toEqual({ verb: 'read', targets: ['src/example.ts'] });
    expect(chat.messages[0]?.text).not.toContain(folder);
  });
});

it('normalizes Windows paths even when the stream fixture runs on another OS', () => {
  const chat = replay(
    claudeAdapter(),
    [fixture('claude', 'Read', { file_path: 'C:\\product\\src\\example.ts' })],
    fresh(),
    'C:\\product',
  );
  expect(chat.messages[0]?.tool?.targets).toEqual(['src/example.ts']);
});

it('marks the exact Claude call once from a later tool result and result denials', () => {
  const chat = replay(claudeAdapter(), [
    fixture('claude', 'Bash', { command: 'git commit' }),
    fixture('claude', 'Read', { path: 'plan/brief.md' }, 'call-2'),
    {
      type: 'user',
      message: {
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'call-1',
            is_error: true,
            content: 'Permission to use Bash has been denied.',
          },
        ],
      },
    },
    { type: 'result', is_error: false, permission_denials: [{ tool_use_id: 'call-1' }] },
  ]);
  expect(chat.messages).toHaveLength(2);
  expect(chat.messages[0]?.tool).toEqual({ verb: 'ran', targets: ['git commit'], refused: true });
  expect(chat.messages[1]?.tool?.refused).toBeUndefined();
  expect(chat.messages[0]?.text.match(/Not allowed/g)).toHaveLength(1);
});

const claudeRefusals = [
  ['Bash', { command: 'pnpm verify > check.log 2>&1' }, 'redirect', 'by itself in the foreground'],
  [
    'PowerShell',
    { command: 'pnpm lint > check.log 2>&1' },
    'redirect',
    'by itself in the foreground',
  ],
  ['Monitor', { command: 'pnpm test' }, 'monitor', 'Monitor can run its own commands'],
  [
    'Read',
    { file_path: '../claude-/project/session/tasks/task-1.output' },
    'taskOutput',
    'needs permission to read the task output',
  ],
  ['TaskOutput', { task_id: 'task-1' }, 'taskOutput', 'needs permission to read the task output'],
  ['Bash', { command: 'pnpm format' }, 'command', 'use a listed command'],
  ['Write', { file_path: '.ape/chats/chat.json' }, 'permission', 'ask the person how to continue'],
] as const;

it.each(claudeRefusals)(
  'carries the %s denial reason from Claude into the coding line',
  async (name, input, reason, words) => {
    vi.stubEnv('LC_ALL', 'en');
    const result = {
      type: 'result',
      is_error: false,
      permission_denials: [{ tool_use_id: 'call-1', tool_name: name, tool_input: input }],
    };
    expect(claudeAdapter().parse(JSON.stringify(result))).toEqual([
      { kind: 'refused', id: 'call-1', reason },
      { kind: 'done' },
    ]);
    const chat = await completedReplay(claudeAdapter(), [fixture('claude', name, input), result], {
      ...fresh(),
      work: 'coding',
    });
    expect(chat.messages[0]?.tool).toMatchObject({ refused: true, reason });
    expect(chat.messages[0]?.text).toContain(words);
    expect(chat.messages[0]?.text).toContain(chat.messages[0]?.tool?.targets[0]);
    expect(chat.messages.some((message) => message.permission)).toBe(false);
  },
);

it('shows a refused command without control or direction characters', () => {
  vi.stubEnv('LC_ALL', 'en');
  const marks = `${String.fromCharCode(0x202e)}${String.fromCharCode(7)}`;
  const text = refusalText('redirect', 'ran', `pnpm verify > ${marks}evil x`);
  expect(text).toContain('pnpm verify > evil x');
  expect(text).not.toContain(String.fromCharCode(0x202e));
  expect(text).not.toContain(String.fromCharCode(7));
});

it('reports an early refusal once and bounds its plain-text command', () => {
  vi.stubEnv('LC_ALL', 'en');
  const command = `pnpm verify > <b>file</b> ${'log '.repeat(400)}2>&1`;
  const adapter = claudeAdapter();
  const call = fixture('claude', 'Bash', { command });
  const denied = {
    type: 'user',
    message: {
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'call-1',
          is_error: true,
          content: 'Permission to use Bash has been denied.',
        },
      ],
    },
  };
  adapter.parse(JSON.stringify(call));
  expect(adapter.parse(JSON.stringify(denied))).toEqual([
    { kind: 'refused', id: 'call-1', reason: 'redirect' },
  ]);
  const chat = replay(
    claudeAdapter(),
    [
      call,
      denied,
      {
        type: 'result',
        is_error: false,
        permission_denials: [{ tool_use_id: 'call-1' }],
      },
    ],
    { ...fresh(), work: 'coding' },
  );
  expect(chat.messages).toHaveLength(1);
  expect(chat.messages[0]?.text).toContain(`${command.slice(0, 300)}…`);
  expect(chat.messages[0]?.text.match(/foreground/g)).toHaveLength(1);
});

it('gives a refused outside Claude read a notice naming the setting and file', async () => {
  const chat = await completedReplay(claudeAdapter(), [
    fixture('claude', 'Read', { path: '../reference/Panel.tsx' }),
    { type: 'result', is_error: false, permission_denials: [{ tool_use_id: 'call-1' }] },
  ]);
  expect(chat.messages[0]?.tool?.refused).toBe(true);
  expect(chat.messages[1]?.permission).toEqual({
    path: resolve(folder, '../reference'),
    setting: 'permissions.additionalDirectories',
    file: '.claude/settings.local.json',
  });
  expect(chat.messages[1]?.text).toContain('Allow it in the studio, or go on without it.');
});

it('does not ask for permission on a linked BuffCore read', async () => {
  const product = resolve('../../apps/playground');
  const chat = await completedReplay(
    claudeAdapter(),
    [
      fixture('claude', 'Read', { path: '../../packages/admin-shell/src/components/Panel.tsx' }),
      { type: 'result', is_error: false, permission_denials: [{ tool_use_id: 'call-1' }] },
    ],
    fresh(),
    product,
  );
  expect(chat.messages).toHaveLength(1);
  expect(chat.messages[0]?.tool?.refused).toBe(true);
});

it('keeps an ordinary failed read distinct from a refusal', () => {
  const chat = replay(claudeAdapter(), [
    fixture('claude', 'Read', { path: '../missing.txt' }),
    {
      type: 'user',
      message: {
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'call-1',
            is_error: true,
            content: 'File does not exist',
          },
        ],
      },
    },
  ]);
  expect(chat.messages).toHaveLength(1);
  expect(chat.messages[0]?.tool?.refused).toBeUndefined();
});

it.each(['not allowed', 'Permission denied', 'EACCES', 'EPERM', 'exec command rejected by user'])(
  'never reads a Codex refusal from successful command output: %s',
  (output) => {
    for (const started of [false, true]) {
      const chat = replay(codexAdapter(), [
        ...(started ? [fixture('codex', 'command_execution', { command: 'cat docs/X.md' })] : []),
        {
          type: 'item.completed',
          item: {
            id: 'call-1',
            type: 'command_execution',
            command: 'cat docs/X.md',
            status: 'completed',
            exit_code: 0,
            aggregated_output: output,
          },
        },
      ]);
      expect(chat.messages).toHaveLength(started ? 1 : 0);
      expect(chat.messages.some((message) => message.tool?.refused)).toBe(false);
      endTurn(chat, Date.now(), 0, false);
      expect(chat.messages.at(-1)?.end?.refused).toBeUndefined();
    }
  },
);

it.each(['claude', 'codex', 'opencode'] as const)(
  '%s keeps a failing shell permission error distinct from refusal',
  (agent) => {
    const name = agent === 'codex' ? 'command_execution' : 'Bash';
    const failure =
      agent === 'claude'
        ? {
            type: 'user',
            message: {
              content: [
                {
                  type: 'tool_result',
                  tool_use_id: 'call-1',
                  is_error: true,
                  content: 'cat: docs/X.md: Permission denied (EACCES)',
                },
              ],
            },
          }
        : agent === 'codex'
          ? {
              type: 'item.completed',
              item: {
                id: 'call-1',
                type: 'command_execution',
                status: 'failed',
                exit_code: 1,
                error: { message: 'Permission denied' },
                aggregated_output: 'Permission denied',
              },
            }
          : {
              type: 'tool_use',
              part: {
                callID: 'call-1',
                tool: 'bash',
                state: {
                  status: 'error',
                  input: { command: 'cat docs/X.md' },
                  error: 'Permission denied',
                },
              },
            };
    const chat = replay(factories[agent](), [
      fixture(agent, name, { command: 'cat docs/X.md' }),
      failure,
    ]);
    expect(chat.messages).toHaveLength(1);
    expect(chat.messages[0]?.tool?.refused).toBeUndefined();
    endTurn(chat, Date.now(), 0, false);
    expect(chat.messages.at(-1)?.end?.refused).toBeUndefined();
  },
);

it.each([
  "Claude requested permissions to use Read, but you haven't granted it yet.",
  'Permission to use Read has been denied.',
])('recognizes Claude’s own refusal: %s', (content) => {
  const chat = replay(claudeAdapter(), [
    fixture('claude', 'Read', { path: 'plan/brief.md' }),
    {
      type: 'user',
      message: {
        content: [{ type: 'tool_result', tool_use_id: 'call-1', is_error: true, content }],
      },
    },
  ]);
  expect(chat.messages[0]?.tool?.refused).toBe(true);
});

it.each([
  { status: 'refused' },
  { status: 'failed', error: { code: 'approval_rejected', message: 'No approval' } },
  { status: 'failed', error: { code: 'sandbox_denied', message: 'Sandbox refusal' } },
  { status: 'failed', error: { message: 'exec command rejected by user' } },
])('recognizes Codex’s own refusal envelope: %j', (refusal) => {
  const chat = replay(codexAdapter(), [
    fixture('codex', 'command_execution', { command: 'git commit' }),
    { type: 'item.completed', item: { id: 'call-1', type: 'command_execution', ...refusal } },
  ]);
  expect(chat.messages).toHaveLength(1);
  expect(chat.messages[0]?.tool?.refused).toBe(true);
});

it('uses an absolute Windows folder in the permission setting, even across drives', async () => {
  const chat = await completedReplay(
    claudeAdapter(),
    [
      fixture('claude', 'Read', { path: 'D:\\reference\\Panel.tsx' }),
      { type: 'result', is_error: false, permission_denials: [{ tool_use_id: 'call-1' }] },
    ],
    fresh(),
    'C:\\product',
  );
  expect(chat.messages[1]?.permission?.path).toBe('D:\\reference');
  expect(chat.messages[1]?.text).toContain('D:\\reference');
});

it('marks a Codex call declined later without a permission notice', () => {
  const chat = replay(codexAdapter(), [
    fixture('codex', 'read_file', { path: '../reference/Panel.tsx' }),
    {
      type: 'item.completed',
      item: {
        id: 'call-1',
        type: 'mcp_tool_call',
        tool: 'read_file',
        status: 'declined',
      },
    },
  ]);
  expect(chat.messages).toHaveLength(1);
  expect(chat.messages[0]?.tool).toEqual({
    verb: 'read',
    targets: [resolve(folder, '../reference/Panel.tsx').replaceAll('\\', '/')],
    refused: true,
  });
});

it('keeps the real Windows proof’s PowerShell command and long outside read paths intact', async () => {
  const chat = await completedReplay(
    claudeAdapter(),
    windowsProof,
    fresh(),
    'C:/Users/someone/Projects/product',
  );
  expect(chat.messages[0]?.tool).toEqual({ verb: 'ran', targets: ['Get-Content package.json'] });
  expect(chat.messages[1]?.tool?.targets).toEqual([
    'C:/Users/someone/Documents/Projects/BuffCore/.claude/worktrees/w3/packages/tokens/package.json',
  ]);
  expect(chat.messages[2]?.tool?.targets).toEqual([
    'C:/Users/someone/Documents/Projects/ux-audit/tidybook/package.json',
  ]);
  expect(chat.messages[3]?.permission?.path).toBe(
    'C:\\Users\\someone\\Documents\\Projects\\ux-audit\\tidybook',
  );
  expect(chat.messages[3]?.permission?.path).not.toBe('C:\\Users\\someone');
  expect(JSON.stringify(chat)).not.toContain('[redacted]');
});

it.each([
  ['claude', 'PowerShell'],
  ['claude', 'Bash'],
  ['claude', 'pwsh'],
  ['codex', 'command_execution'],
  ['codex', 'exec_command'],
  ['codex', 'shell_command'],
  ['opencode', 'bash'],
  ['opencode', 'shell'],
  ['opencode', 'run_shell_command'],
] as const)('maps %s’s %s shell to ran with its command', (agent, name) => {
  const chat = replay(factories[agent](), [
    fixture(agent, name, { command: 'Get-Content package.json' }),
  ]);
  expect(chat.messages[0]?.tool).toEqual({ verb: 'ran', targets: ['Get-Content package.json'] });
});

it.each(['Read', 'Edit', 'Write', 'Grep'])(
  'preserves a 60-character %s path with several separators',
  (name) => {
    const path = 'src/abcdefghijklmnopqrstuvwxyz/abcdefghijklmnopqrstu/file.ts';
    expect(path).toHaveLength(60);
    const chat = replay(claudeAdapter(), [fixture('claude', name, { path })]);
    expect(chat.messages[0]?.tool?.targets).toEqual([path]);
    expect(chat.messages[0]?.text).toContain(path);
  },
);

it('keeps Codex’s namespaced exec command and cmd argument', () => {
  const chat = replay(codexAdapter(), [
    fixture('codex', 'functions.exec_command', { cmd: 'Get-Content package.json' }),
  ]);
  expect(chat.messages[0]?.tool).toEqual({ verb: 'ran', targets: ['Get-Content package.json'] });
});

it('shows an outside search path with nested parent steps as an absolute path', () => {
  const chat = replay(
    claudeAdapter(),
    [fixture('claude', 'Grep', { path: 'src/../../reference' })],
    fresh(),
    'C:/product',
  );
  expect(chat.messages[0]?.tool?.targets).toEqual(['C:/reference']);
});

it.each(['Read', 'Edit', 'Write', 'Grep'])(
  'shows an outside absolute %s path without parent traversal',
  (name) => {
    const path = 'C:/Users/someone/Documents/Projects/ux-audit/tidybook/package.json';
    const chat = replay(
      claudeAdapter(),
      [fixture('claude', name, { path })],
      fresh(),
      'C:/Users/someone/Projects/product',
    );
    expect(chat.messages[0]?.tool?.targets).toEqual([path]);
    expect(chat.messages[0]?.text).not.toContain('../');
  },
);

it.each([
  'sk-test-abcdefghijklmnopqrstuv',
  ['ghp_', 'abcdefghijklmnopqrstuvwxyz1234567890'].join(''),
  ['AKIA', 'ABCDEFGHIJKLMNOP'].join(''),
  ['github_pat_', 'abcdefghijklmnopqrstuvwxyz1234567890'].join(''),
])('masks a known token shape in a path and its permission notice: %s', async (token) => {
  const chat = await completedReplay(
    claudeAdapter(),
    [
      fixture('claude', 'Read', { path: `C:/reference/${token}/file.ts` }),
      { type: 'result', is_error: false, permission_denials: [{ tool_use_id: 'call-1' }] },
    ],
    fresh(),
    'C:/product',
  );
  expect(chat.messages[0]?.tool?.targets).toEqual(['C:/reference/[redacted]/file.ts']);
  expect(chat.messages[1]?.permission?.path).toBe('C:\\reference\\[redacted]');
  expect(JSON.stringify(chat)).not.toContain(token);
});

it('strips path controls and caps length while preserving ordinary hashes and numeric names', () => {
  const path = `src/${'a1'.repeat(32)}/20261106123456.json`;
  expect(pathText(path)).toBe(path);
  expect(pathText('src/\u0000one\n\u0085.ts')).toBe('src/one.ts');
  expect(pathText(`src/${'a'.repeat(2500)}`)).toHaveLength(2000);
});

it('still redacts opaque values in a shell command', () => {
  const opaque = 'a'.repeat(64);
  const chat = replay(claudeAdapter(), [
    fixture('claude', 'PowerShell', { command: `Write-Output ${opaque}` }),
  ]);
  expect(chat.messages[0]?.tool).toEqual({ verb: 'ran', targets: ['Write-Output [redacted]'] });
});

it.each([
  'The user rejected this permission request',
  'The user rejected permission to use this specific tool call.',
])('maps a completed OpenCode refusal without counting its earlier call again: %s', (error) => {
  const chat = replay(opencodeAdapter(), [
    fixture('opencode', 'read', { path: '../reference/Panel.tsx' }),
    {
      type: 'tool_use',
      part: {
        callID: 'call-1',
        tool: 'read',
        state: {
          status: 'error',
          input: { path: '../reference/Panel.tsx' },
          error,
        },
      },
    },
  ]);
  expect(chat.messages).toHaveLength(1);
  expect(chat.messages[0]?.tool?.refused).toBe(true);
});

it('stores one Codex file-change call for all its targets, without duplicate file bubbles', () => {
  const item = {
    id: 'patch-1',
    type: 'file_change',
    changes: [
      { path: join(folder, 'one.ts'), kind: 'update' },
      { path: join(folder, 'two.ts'), kind: 'add' },
    ],
  };
  const chat = replay(codexAdapter(), [
    { type: 'item.started', item },
    {
      type: 'item.completed',
      item: { id: 'reply-1', type: 'agent_message', text: 'The patch is ready.' },
    },
    { type: 'item.completed', item },
  ]);
  expect(chat.messages).toHaveLength(2);
  expect(chat.messages[0]?.tool).toEqual({ verb: 'edit', targets: ['one.ts', 'two.ts'] });
  expect(chat.messages[1]?.text).toBe('The patch is ready.');
});

it('keeps a standalone file line after a read and does not match a previous turn’s edits', () => {
  const chat = fresh();
  chat.messages.push({
    from: 'system',
    text: 'An old edit',
    at: new Date().toISOString(),
    tool: { verb: 'edit', targets: ['one.ts'] },
  });
  const adapter: ChatAdapter = {
    ...claudeAdapter(),
    parse: () => [
      { kind: 'tool', name: 'Read', verb: 'read', targets: ['two.ts'] },
      { kind: 'file', path: join(folder, 'one.ts') },
    ],
  };
  replay(adapter, [{}], chat);
  expect(chat.messages).toHaveLength(3);
  expect(chat.messages[2]?.text).toContain('one.ts');
  expect(chat.messages[2]?.tool).toBeUndefined();
});

it('measures end time from the studio, counts only this turn and ignores agent timing', () => {
  vi.spyOn(Date, 'now').mockReturnValue(125_900);
  const chat = fresh();
  chat.messages.push({
    from: 'system',
    text: 'Previous turn',
    at: new Date().toISOString(),
    tool: { verb: 'ran', targets: ['old'], refused: true },
  });
  replay(
    claudeAdapter(),
    [
      fixture('claude', 'Bash', { command: 'git commit' }),
      {
        type: 'result',
        is_error: false,
        duration_ms: 999999,
        permission_denials: [{ tool_use_id: 'call-1' }],
      },
    ],
    chat,
  );
  endTurn(chat, 0, 1, false);
  expect(chat.messages.at(-1)?.end).toEqual({ seconds: 125, refused: 1 });
  expect(chat.messages.at(-1)?.text).toBe('Done in 2:05 · 1 call refused');
});

it('translates stored tool and end words in Spanish and marks a failed end', () => {
  vi.stubEnv('LC_ALL', 'es_ES.UTF-8');
  vi.spyOn(Date, 'now').mockReturnValue(20_000);
  const chat = replay(claudeAdapter(), [fixture('claude', 'custom_tool', {})]);
  expect(chat.messages[0]?.text).toBe('Herramienta: custom_tool');
  endTurn(chat, 0, 0, true);
  expect(chat.messages.at(-1)?.end).toEqual({ seconds: 20, failed: true });
  expect(chat.messages.at(-1)?.text).toContain('Se detuvo tras');
});

it('gives an outside Claude read a limit refused no folder notice: no folder lets a limit through', async () => {
  const chat = await completedReplay(claudeAdapter(), [
    fixture('claude', 'Read', { path: '../keys/.gnupg/private-keys' }),
    {
      type: 'user',
      message: {
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'call-1',
            is_error: true,
            content: limitText('limits.secrets', { part: '.gnupg' }),
          },
        ],
      },
    },
    { type: 'result', is_error: false, permission_denials: [{ tool_use_id: 'call-1' }] },
  ]);
  expect(chat.messages[0]?.tool?.refused).toBe(true);
  expect(chat.messages.some((message) => message.permission)).toBe(false);
});
