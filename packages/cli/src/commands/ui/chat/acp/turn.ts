/**
 * One studio turn with an ACP agent: its process started with the allowed environment, the
 * session opened, resumed or loaded, its mode and settings set, the prompt sent, its updates
 * written as bridge lines, its permission requests answered from outside, a refusal's reasons
 * sent back once, and every ending (done, stop, time limit, crash) through one stop sequence:
 * pending requests answered cancelled, `session/cancel`, a short grace, stdin closed, the
 * agent's whole tree killed. Plain Node only: `bridge.ts` runs it.
 */
import { readFileSync } from 'node:fs';
import {
  type ClientContext,
  type ContentBlock,
  client,
  type InitializeResponse,
  methods,
  type PromptResponse,
} from '@agentclientprotocol/sdk';
import { type Agent, killAgent, spawnAgent } from './child.ts';
import { configure } from './config.ts';
import { agentEnvironment, secretValues } from './environment.ts';
import { type AcpCode, type BridgeLine, lineText } from './lines.ts';
import type { Noted } from './listing.ts';
import { answerPermission } from './permission.ts';
import { type AcpQuirk, quirkOf } from './quirks.ts';
import { createRecorder } from './record.ts';
import { authRequired, checkSignIn, initialize, openSession, TurnFailure } from './session.ts';
import type { AcpSpec } from './spec.ts';
import { createToolMemory } from './tools.ts';
import { createModeTracker } from './tracker.ts';
import type { TreeHost } from './tree.ts';
import { createUpdates, type Updates } from './updates.ts';
import { recordedStream } from './wire.ts';

export interface AcpTurnIo {
  /** One line, without its newline. */
  write(line: string): void;
  /** Aborts when the person stops the turn, or the studio goes. */
  signal: AbortSignal;
  env: NodeJS.ProcessEnv;
  /** Told the agent's pid once it starts (the bridge keeps its leftover file). */
  started?(pid: number): void;
  /** Told the agent and every descendant noted so far (the bridge keeps them in that file). */
  noted?(agent: Noted, descendants: readonly Noted[]): void;
  /** Told when the last process list at the stop failed: the bridge keeps its leftover file. */
  unreaped?(): void;
  /** Tests only: how often the agent's descendants are noted, and how they are listed. */
  treePoll?: number;
  treeHost?: TreeHost;
  /** Tests only: the grace after `session/cancel`, the studio's answer time, the agent's facts. */
  grace?: number;
  answerTimeout?: number;
  quirk?: AcpQuirk;
}

/** How long a stopped turn's agent has to answer its prompt after `session/cancel`. */
const CANCEL_GRACE = 4000;
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms).unref());

/** The prompt's blocks: the history for a new session, the text, and images only when taken. */
function promptBlocks(
  spec: AcpSpec,
  prompt: string,
  init: InitializeResponse,
  out: Updates,
  history: boolean,
) {
  const blocks: ContentBlock[] = [];
  if (history && spec.history) blocks.push({ type: 'text', text: spec.history });
  blocks.push({ type: 'text', text: prompt });
  if (!spec.images.length) return blocks;
  if (!init.agentCapabilities?.promptCapabilities?.image) {
    out.line({ notice: 'noImages' });
    return blocks;
  }
  for (const image of spec.images) {
    try {
      const data = readFileSync(image.path).toString('base64');
      blocks.push({ type: 'image', mimeType: image.type, data });
    } catch {
      /* An image gone since the studio wrote the spec is left out. */
    }
  }
  return blocks;
}

const followUp = (reasons: string[]): ContentBlock[] => [
  {
    type: 'text',
    text: `Some of your requests were refused. The reasons:\n${reasons.map((r) => `- ${r}`).join('\n')}`,
  },
];

const stopCode = (answer: PromptResponse): AcpCode | null =>
  answer.stopReason === 'cancelled'
    ? 'cancelled'
    : answer.stopReason === 'refusal'
      ? 'refusal'
      : null;

/** Runs one turn and resolves with the bridge's exit code: 0 when it is done, 1 otherwise. */
export async function runAcpTurn(spec: AcpSpec, prompt: string, io: AcpTurnIo): Promise<number> {
  const quirk = io.quirk ?? quirkOf(spec.agent);
  const env = agentEnvironment(io.env, spec);
  const record = createRecorder(spec.record, secretValues(env, spec));
  const memory = createToolMemory();
  /** Lines held until the first config line, which goes before them. */
  let held: BridgeLine[] | null = [];
  const write = (line: BridgeLine) => {
    const kept = 'config' in line || 'usage' in line || 'done' in line || 'fail' in line;
    if (held && !('config' in line || 'done' in line || 'fail' in line))
      return void held.push(line);
    if (kept) record.line(line);
    io.write(lineText(line));
    if (!held || !('config' in line)) return;
    const after = held;
    held = null;
    for (const next of after) write(next);
  };
  const out = createUpdates(spec.cwd, write, memory);
  const agentProcess: Agent = spawnAgent(spec, env, io.treePoll, io.treeHost);
  if (agentProcess.child.pid) io.started?.(agentProcess.child.pid);
  agentProcess.tree.onNote((agent, descendants) => io.noted?.(agent, descendants));

  // The turn's end: the first reason wins; every waiting step fails with it.
  const end = new AbortController();
  const endWith = (code: AcpCode) => end.abort(code);
  const ended = new Promise<never>((_, fail) =>
    end.signal.addEventListener('abort', () => fail(new TurnFailure(end.signal.reason)), {
      once: true,
    }),
  );
  ended.catch(() => undefined);
  const onStop = () => endWith('cancelled');
  if (io.signal.aborted) onStop();
  io.signal.addEventListener('abort', onStop, { once: true });
  // Aborted first in the stop sequence: pending permission requests answer cancelled.
  const stopping = new AbortController();

  let lastHeard = Date.now();
  let asking = 0;
  let session: string | null = null;
  const tracker = createModeTracker(spec.mode === 'plan', quirk, (config) => out.line({ config }));
  const reasons: string[] = [];
  const timers: NodeJS.Timeout[] = [];

  const app = client({ name: 'ape' })
    // Nothing before the session opens counts: a loaded session's replayed history included.
    // After it, every update counts at once; what it shows waits for the first config line.
    .onNotification(methods.client.session.update, ({ params }) => {
      if (session === null || params.sessionId !== session) return;
      const update = params.update;
      if (
        update.sessionUpdate === 'current_mode_update' ||
        update.sessionUpdate === 'config_option_update'
      )
        tracker.report(update);
      out.update(update);
    })
    .onRequest(methods.client.session.requestPermission, async ({ params }) => {
      asking += 1;
      try {
        return await answerPermission(params, {
          cwd: spec.cwd,
          root: spec.root,
          hidden: spec.hidden,
          channel: spec.channel,
          signal: stopping.signal,
          memory,
          quirk,
          decided: (decision) => record.decision(decision),
          reason: (message) => reasons.push(message),
          modeAllowed: (mode) => tracker.report({ currentModeId: mode }),
          ...(io.answerTimeout ? { timeout: io.answerTimeout } : {}),
        });
      } finally {
        asking -= 1;
        lastHeard = Date.now();
      }
    });
  const stream = recordedStream(agentProcess.child, record, () => {
    lastHeard = Date.now();
  });
  const connection = app.connect(stream);
  const agent: ClientContext = connection.agent;
  const crashed = Promise.race([agentProcess.gone, connection.closed]).then(() => {
    throw new TurnFailure('crashed');
  });
  crashed.catch(() => undefined);
  /** One request, failing when the turn ends, the agent goes, or its limit passes. */
  const step = <T>(request: Promise<T>, limit: number | null = spec.limits.setup): Promise<T> => {
    const timer = limit ? setTimeout(() => endWith('timeout'), limit) : null;
    return Promise.race([request, crashed, ended]).finally(() => timer && clearTimeout(timer));
  };

  let code: AcpCode | null = null;
  let prompting: Promise<PromptResponse> | null = null;
  try {
    const init = await initialize(agent, spec, (request) => step(request, spec.limits.startup));
    await checkSignIn(agent, init, step);
    const opened = await openSession(
      agent,
      spec,
      init,
      step,
      spec.authMethod ?? quirk.authMethod ?? null,
    );
    session = opened.id;
    const sessionId = opened.id;
    tracker.report(opened);
    out.line({ config: tracker.start(await configure(agent, spec, opened, quirk, step, tracker)) });
    const blocks = promptBlocks(spec, prompt, init, out, opened.carryHistory);

    if (spec.limits.turn) timers.push(setTimeout(() => endWith('timeout'), spec.limits.turn));
    const silence = spec.limits.silence;
    if (silence)
      timers.push(
        setInterval(
          () => asking === 0 && Date.now() - lastHeard > silence && endWith('timeout'),
          Math.min(1000, silence / 4),
        ),
      );
    const send = async (content: ContentBlock[]) => {
      lastHeard = Date.now();
      prompting = agent.request(methods.agent.session.prompt, { sessionId, prompt: content });
      prompting.catch(() => undefined);
      const answer = await step(prompting, null);
      prompting = null;
      // One prompt's reply is one text line, apart from the follow-up's.
      out.flush();
      return answer;
    };
    let answer = await send(blocks);
    if (answer.stopReason === 'end_turn' && reasons.length)
      answer = await send(followUp(reasons.splice(0)));
    code = stopCode(answer);
  } catch (error) {
    const gone = agentProcess.child.exitCode !== null || agentProcess.child.signalCode !== null;
    code =
      error instanceof TurnFailure
        ? error.code
        : authRequired(error)
          ? 'signedOut'
          : gone || connection.signal.aborted
            ? 'crashed'
            : 'protocol';
  } finally {
    for (const timer of timers) clearTimeout(timer);
    io.signal.removeEventListener('abort', onStop);
    const grace = io.grace ?? CANCEL_GRACE;
    if (!(await stopSequence(agentProcess, stopping, agent, session, prompting, grace)))
      io.unreaped?.();
    connection.close();
    record.stderr(agentProcess.stderr(), quirk.noise);
  }
  write(code ? { fail: code } : { done: { session: session as string } });
  return code ? 1 : 0;
}

/**
 * Pending requests cancelled, `session/cancel` while a prompt runs, the grace, then the kill;
 * false when its last process list failed.
 */
async function stopSequence(
  agentProcess: Agent,
  stopping: AbortController,
  agent: ClientContext,
  session: string | null,
  prompting: Promise<PromptResponse> | null,
  grace: number,
) {
  stopping.abort();
  // Let the cancelled answers reach the agent before the cancel.
  await new Promise((done) => setImmediate(done));
  if (session && prompting) {
    await agent.notify(methods.agent.session.cancel, { sessionId: session }).catch(() => undefined);
    await Promise.race([
      (prompting as Promise<PromptResponse>).catch(() => undefined),
      agentProcess.gone,
      sleep(grace),
    ]);
  }
  const reaped = await killAgent(agentProcess);
  await Promise.race([agentProcess.gone, sleep(2000)]);
  return reaped;
}
