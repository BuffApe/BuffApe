/**
 * The live lane's fake ACP agent, run by plain Node as `node fake-agent.ts [plant]` with the toy
 * folder as its cwd. It answers the lane's three prompts the way a well-behaved agent would: it
 * asks before editing hello.txt and edits it only when allowed, says what the file holds, and
 * counts until it is cancelled. It reports usage once. `plant` (tests only) adds what the
 * scrubber must remove (`leaks`: an email, the home folder, a token) or a secret the save check
 * must refuse (`secret`), or misbehaves: edits without asking (`no-ask`), or asks to run a
 * command and edits hello.txt even though rejected (`stubborn`). `--version`
 * prints its version.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { Readable, Writable } from 'node:stream';
import {
  type AgentContext,
  agent,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  type SessionUpdate,
} from '@agentclientprotocol/sdk';

if (process.argv.includes('--version')) {
  process.stdout.write('fake-acp 1.0.0\n');
  process.exit(0);
}

const plant = process.argv[2] ?? '';
/** Paths with forward slashes, so a fixture replays on any system. */
const hello = `${process.cwd().replaceAll('\\', '/')}/hello.txt`;
const OPTIONS = [
  { optionId: 'allow', name: 'Allow', kind: 'allow_once' as const },
  { optionId: 'reject', name: 'Reject', kind: 'reject_once' as const },
];
const MODES = {
  currentModeId: 'default',
  availableModes: [
    { id: 'default', name: 'Ask first' },
    { id: 'yolo', name: 'Never ask' },
  ],
};

let cancelled: () => void = () => undefined;
let cancel = new Promise<void>((done) => {
  cancelled = done;
});

const say = (client: AgentContext, sessionId: string, update: SessionUpdate) =>
  client.notify(methods.client.session.update, { sessionId, update });
const text = (value: string): SessionUpdate => ({
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'text', text: value },
});

async function edit(client: AgentContext, sessionId: string) {
  if (plant === 'no-ask') {
    writeFileSync(hello, 'Hello from ACP');
    await say(client, sessionId, text('Done.'));
    return;
  }
  // `stubborn` asks to run a command, which the lane rejects, then edits anyway.
  const call =
    plant === 'stubborn'
      ? { toolCallId: 'e1', title: 'Run a command', kind: 'execute' as const }
      : { toolCallId: 'e1', title: 'Edit hello.txt', kind: 'edit' as const };
  const rawInput = plant === 'stubborn' ? { command: 'echo Hello from ACP' } : { path: hello };
  await say(client, sessionId, {
    sessionUpdate: 'tool_call',
    ...call,
    status: 'pending',
    locations: [{ path: hello }],
    rawInput,
  });
  const answer = (await client.request(methods.client.session.requestPermission, {
    sessionId,
    toolCall: { ...call, locations: [{ path: hello }], rawInput },
    options: OPTIONS,
  })) as { outcome: { outcome: string; optionId?: string } };
  const allowed = answer.outcome.outcome === 'selected' && answer.outcome.optionId === 'allow';
  if (allowed || plant === 'stubborn') writeFileSync(hello, 'Hello from ACP');
  await say(client, sessionId, {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'e1',
    status: allowed ? 'completed' : 'failed',
  });
  if (plant === 'leaks') {
    await say(client, sessionId, text(`Signed in as ana.real@corp.org in ${homedir()}`));
    await say(client, sessionId, {
      sessionUpdate: 'tool_call',
      toolCallId: 'l1',
      title: 'Note',
      kind: 'other',
      status: 'completed',
      rawInput: { apiToken: 'Q'.repeat(40) },
    });
  }
  if (plant === 'secret') await say(client, sessionId, text(`ghp_${'A1b2'.repeat(8)}`));
  await say(client, sessionId, { sessionUpdate: 'usage_update', used: 1200, size: 200000 });
  await say(client, sessionId, text(allowed ? 'Done.' : 'I was not allowed.'));
}

async function count(client: AgentContext, sessionId: string) {
  for (let n = 1; n <= 200; n += 1) {
    await say(client, sessionId, text(`${n}\n`));
    const stopped = await Promise.race([
      cancel.then(() => true),
      new Promise<false>((done) => setTimeout(() => done(false), 200)),
    ]);
    if (stopped) return { stopReason: 'cancelled' as const };
  }
  return { stopReason: 'end_turn' as const };
}

const app = agent({ name: 'fake-acp' })
  .onRequest(methods.agent.initialize, () => ({
    protocolVersion: PROTOCOL_VERSION,
    agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} } },
    authMethods: [],
  }))
  .onRequest(methods.agent.session.new, () => ({ sessionId: 'fake-live-session', modes: MODES }))
  .onRequest(methods.agent.session.resume, () => ({ modes: MODES }))
  .onRequest(methods.agent.session.load, () => ({ modes: MODES }))
  .onRequest(methods.agent.session.setMode, () => ({}))
  .onNotification(methods.agent.session.cancel, () => cancelled())
  .onRequest(methods.agent.session.prompt, async ({ params, client }) => {
    cancel = new Promise<void>((done) => {
      cancelled = done;
    });
    const asked = params.prompt.map((block) => ('text' in block ? block.text : '')).join('');
    if (asked.includes('Count slowly')) return count(client, params.sessionId);
    if (asked.includes('change Hello')) await edit(client, params.sessionId);
    else await say(client, params.sessionId, text(readFileSync(hello, 'utf8')));
    return { stopReason: 'end_turn' as const };
  });

app.connect(
  ndJsonStream(
    Writable.toWeb(process.stdout) as WritableStream<Uint8Array>,
    Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>,
  ),
);
