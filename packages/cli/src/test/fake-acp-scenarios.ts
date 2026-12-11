/**
 * The fake ACP agent's prompt scenarios (see `fake-acp-agent.ts`). Any permission it is granted
 * with an `allow_once` option writes `marker.txt`, so a test sees whether a request was allowed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  type AgentContext,
  methods,
  type PermissionOption,
  type PromptResponse,
  type SessionUpdate,
  type ToolCallUpdate,
} from '@agentclientprotocol/sdk';
import { modeScenarios } from './fake-acp-modes.ts';
import { forever, PROCESS_SCENARIOS } from './fake-acp-process.ts';

export const cwd = process.cwd();
let cancelled: () => void = () => undefined;
const cancel = new Promise<void>((done) => {
  cancelled = done;
});
export const onCancel = () => cancelled();

export const OPTIONS: PermissionOption[] = [
  { optionId: 'always', name: 'Always', kind: 'allow_always' },
  { optionId: 'once', name: 'Once', kind: 'allow_once' },
  { optionId: 'no', name: 'No', kind: 'reject_once' },
];

export async function say(client: AgentContext, sessionId: string, update: SessionUpdate) {
  await client.notify(methods.client.session.update, { sessionId, update });
}
export const text = (value: string): SessionUpdate => ({
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'text', text: value },
});

async function ask(
  client: AgentContext,
  sessionId: string,
  toolCall: ToolCallUpdate,
  options = OPTIONS,
) {
  const answer = await client.request(methods.client.session.requestPermission, {
    sessionId,
    toolCall,
    options,
  });
  if (answer.outcome.outcome !== 'selected') return 'cancelled';
  const id = answer.outcome.optionId;
  if (options.some((option) => option.optionId === id && option.kind === 'allow_once'))
    writeFileSync(join(cwd, 'marker.txt'), 'allowed\n');
  return id;
}

async function basic(client: AgentContext, sessionId: string) {
  await say(client, sessionId, text('Hello, '));
  await say(client, sessionId, {
    sessionUpdate: 'agent_thought_chunk',
    content: { type: 'text', text: 'hmm' },
  });
  await say(client, sessionId, text('world.'));
  await say(client, sessionId, { sessionUpdate: 'plan', entries: [] });
  const readme = join(cwd, 'readme.md');
  await say(client, sessionId, {
    sessionUpdate: 'tool_call',
    toolCallId: 'r1',
    title: 'Read readme.md',
    kind: 'read',
    status: 'pending',
    locations: [{ path: readme }],
  });
  await say(client, sessionId, {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'r1',
    status: 'completed',
  });
  const edited = join(cwd, 'a.txt');
  // The diff comes with the call; the completing update names the call only by id.
  await say(client, sessionId, {
    sessionUpdate: 'tool_call',
    toolCallId: 'e1',
    title: 'Edit a.txt',
    kind: 'edit',
    status: 'in_progress',
    locations: [{ path: edited }],
    content: [{ type: 'diff', path: edited, oldText: null, newText: 'new\n' }],
  });
  writeFileSync(edited, 'new\n');
  await say(client, sessionId, {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'e1',
    status: 'completed',
  });
  await say(client, sessionId, {
    sessionUpdate: 'tool_call',
    toolCallId: 'x1',
    title: 'Run it',
    kind: 'execute',
  });
  await say(client, sessionId, {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'x1',
    status: 'failed',
  });
  await say(client, sessionId, text('Done.'));
}

/** A tool line the test can stop on: the agent is in its prompt. */
const working = (client: AgentContext, sessionId: string) =>
  say(client, sessionId, {
    sessionUpdate: 'tool_call',
    toolCallId: 'w1',
    title: 'Working',
    kind: 'other',
    status: 'in_progress',
  });

type Scenario = (
  client: AgentContext,
  sessionId: string,
  blocks: { type: string }[],
) => Promise<unknown>;
const outcome = (client: AgentContext, sessionId: string, chosen: string) =>
  say(client, sessionId, text(`outcome:${chosen}`));
const asking =
  (toolCall: ToolCallUpdate, options = OPTIONS): Scenario =>
  async (client, sessionId) =>
    outcome(client, sessionId, await ask(client, sessionId, toolCall, options));

const SCENARIOS: Record<string, Scenario> = {
  basic,
  permission: asking({
    toolCallId: 'p1',
    title: 'Edit notes.txt',
    kind: 'edit',
    locations: [{ path: join(cwd, 'notes.txt') }],
    rawInput: { path: 'notes.txt' },
  }),
  reason: asking({
    toolCallId: 'p1',
    title: 'Edit notes.txt',
    kind: 'edit',
    rawInput: { path: 'notes.txt' },
  }),
  hidden: asking({
    toolCallId: 'h1',
    title: 'Read .env',
    kind: 'read',
    rawInput: { file_path: '.env' },
  }),
  execute: asking({
    toolCallId: 'c1',
    title: 'echo hi',
    kind: 'execute',
    rawInput: { command: 'echo hi' },
  }),
  execlist: asking({
    toolCallId: 'c2',
    title: 'Look',
    kind: 'execute',
    rawInput: { command: ['bash', '-lc', 'cat notes.txt'] },
  }),
  question: asking({
    toolCallId: 'q1',
    title: 'A question',
    content: [{ type: 'content', content: { type: 'text', text: 'Should I use A or B?' } }],
  }),
  switchmode: asking({
    toolCallId: 'm1',
    title: 'Leave plan mode',
    kind: 'switch_mode',
    rawInput: { mode: 'yolo' },
  }),
  dupes: asking(
    { toolCallId: 'd1', title: 'Edit', kind: 'edit', rawInput: { path: 'notes.txt' } },
    [
      { optionId: 'x', name: 'Yes', kind: 'allow_once' },
      { optionId: 'x', name: 'No', kind: 'reject_once' },
    ],
  ),
  byid: async (client, sessionId) => {
    await say(client, sessionId, {
      sessionUpdate: 'tool_call',
      toolCallId: 't1',
      title: 'Read',
      kind: 'read',
      locations: [{ path: join(cwd, '.env') }],
    });
    await outcome(client, sessionId, await ask(client, sessionId, { toolCallId: 't1' }));
  },
  policy: async (client, sessionId) => {
    const policy = JSON.parse(
      readFileSync(join(cwd, 'policy.json'), 'utf8').replaceAll(
        '<cwdurl>',
        pathToFileURL(cwd).href,
      ),
    );
    if (policy.before)
      await say(client, sessionId, { sessionUpdate: 'tool_call', ...policy.before });
    await outcome(
      client,
      sessionId,
      await ask(client, sessionId, policy.toolCall, policy.options ?? OPTIONS),
    );
  },
  /** Past the record's cap: a refused request, an allowed one, and a stderr line. */
  capped: async (client, sessionId) => {
    await say(client, sessionId, text('x'.repeat(5.5 * 1024 * 1024)));
    await ask(client, sessionId, { toolCallId: 'h1', kind: 'read', rawInput: { path: '.env' } });
    const edit = { toolCallId: 'e1', kind: 'edit' as const, rawInput: { path: 'notes.txt' } };
    await outcome(client, sessionId, await ask(client, sessionId, edit));
    process.stderr.write('stderr-after-cap\n');
  },
  /** Its key printed and sent back; its account in auth/status (see the agent). */
  secrets: async (client, sessionId) => {
    process.stderr.write(`my key is ${process.env.MY_KEY}\n`);
    await say(client, sessionId, text(`key:${process.env.MY_KEY}`));
  },
  ...modeScenarios(say, (client, sessionId, toolCall) => ask(client, sessionId, toolCall)),
  usage: async (client, sessionId) =>
    say(client, sessionId, {
      sessionUpdate: 'usage_update',
      used: 1200,
      size: 200000,
      cost: { amount: 0.25, currency: 'USD' },
    }),
  meta: async (client, sessionId) =>
    say(client, sessionId, {
      ...text('with meta'),
      _meta: { secret: 'META-SECRET' },
    } as SessionUpdate),
  env: async () => writeFileSync(join(cwd, 'env.json'), JSON.stringify(Object.keys(process.env))),
  crash: async (client, sessionId) => {
    await say(client, sessionId, text('Starting'));
    process.exit(3);
  },
  slow: async (client, sessionId) => {
    await working(client, sessionId);
    await cancel;
    writeFileSync(join(cwd, 'cancelled.txt'), 'yes\n');
    return { stopReason: 'cancelled' as const };
  },
  hang: async (client, sessionId) => {
    await working(client, sessionId);
    return forever();
  },
  ...PROCESS_SCENARIOS,
  resume: async (client, sessionId) => say(client, sessionId, text('resumed')),
  resumable: async (client, sessionId) => say(client, sessionId, text('resumed')),
};

let prompts = 0;
export async function prompt(
  scenario: string,
  client: AgentContext,
  sessionId: string,
  blocks: { type: string; text?: string }[],
): Promise<PromptResponse> {
  prompts += 1;
  if (prompts > 1) {
    await say(
      client,
      sessionId,
      text(`followup:${blocks.map((block) => block.text ?? '').join('')}`),
    );
    return { stopReason: 'end_turn' as const };
  }
  const answer = await SCENARIOS[scenario]?.(client, sessionId, blocks);
  if (scenario === 'image' || scenario === 'noimage') {
    const images = blocks.filter((block) => block.type === 'image').length;
    await say(client, sessionId, text(`images:${images}`));
  }
  if (scenario === 'history')
    await say(client, sessionId, text(`blocks:${blocks.map((block) => block.text).join('|')}`));
  const stopped = answer as PromptResponse | undefined;
  return stopped?.stopReason ? stopped : { stopReason: 'end_turn' };
}
