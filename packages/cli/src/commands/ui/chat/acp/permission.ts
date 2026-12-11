/**
 * An agent's `session/request_permission`, answered from outside: a call any of whose paths (with
 * what its earlier updates announced) is hidden, outside the root or oddly spelled (`check.ts`)
 * is refused without asking; any other
 * goes to the studio over the turn's permission channel (the protocol `permission-tool.ts`
 * speaks: one call line per connection, one `{ allow, message? }` line back). Only an allow picks
 * the agent's allow-once option; anything else picks reject-once. "Always" is never picked; a
 * missing kind or an id two kinds share answers cancelled, and so does a turn that stops.
 * Plain Node only.
 *
 * Limits: the bridge passes a mode switch to the person; it can't tell them what the mode allows.
 * - An allowed `switch_mode` may go permissive: the card says only "mode", then `modeAsks:false`.
 */
import { connect } from 'node:net';
import type {
  PermissionOption,
  RequestPermissionRequest,
  RequestPermissionResponse,
} from '@agentclientprotocol/sdk';
import { type StudioCall, studioCall } from './calls.ts';
import { checkCall } from './hidden.ts';
import type { PathContext } from './paths.ts';
import type { AcpQuirk } from './quirks.ts';
import type { ToolMemory } from './tools.ts';

/** How one request was decided, for the turn's record. */
export interface Decision {
  id: string;
  outcome: 'allowed' | 'refused' | 'cancelled';
  /** `rule`: the bridge's hidden-path rule; `studio`: the studio's answer. */
  by: 'rule' | 'studio';
  tool?: string;
}

export interface PermissionContext extends PathContext {
  channel: string;
  /** Aborts when the turn stops or ends: a pending request answers cancelled. */
  signal: AbortSignal;
  memory: ToolMemory;
  quirk: AcpQuirk;
  decided: (decision: Decision) => void;
  /** The studio's reason for a refusal, for the follow-up prompt. */
  reason: (message: string) => void;
  /** Told the mode an allowed `switch_mode` moves to. */
  modeAllowed?: (mode: string) => void;
  /** How long the studio has to answer; 30 minutes unless a test says otherwise. */
  timeout?: number;
}

export interface StudioAnswer {
  allow: boolean;
  message?: string;
}

const ANSWER_LIMIT = 64 * 1024;
const THIRTY_MINUTES = 30 * 60 * 1000;
const CANCELLED: RequestPermissionResponse = { outcome: { outcome: 'cancelled' } };

/** The agent's option of one kind; none when it is missing or its id is shared. */
export function pickOption(
  options: readonly PermissionOption[],
  allow: boolean,
): RequestPermissionResponse {
  const kind = allow ? 'allow_once' : 'reject_once';
  const chosen = options.find((option) => option.kind === kind);
  if (!chosen) return CANCELLED;
  const shared = options.some(
    (option) => option.optionId === chosen.optionId && option.kind !== chosen.kind,
  );
  return shared ? CANCELLED : { outcome: { outcome: 'selected', optionId: chosen.optionId } };
}

/** One call to the studio: its answer, or null when the turn stopped. */
export function askStudio(
  channel: string,
  call: StudioCall,
  signal: AbortSignal,
  timeout = THIRTY_MINUTES,
): Promise<StudioAnswer | null> {
  return new Promise((done) => {
    if (signal.aborted) return done(null);
    let text = '';
    let settled = false;
    const socket = connect(channel);
    const finish = (answer: StudioAnswer | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      socket.destroy();
      done(answer);
    };
    const stop = () => finish(null);
    const refuse = () => finish({ allow: false });
    const timer = setTimeout(refuse, timeout);
    signal.addEventListener('abort', stop, { once: true });
    socket.setEncoding('utf8');
    socket.on('connect', () => socket.write(`${JSON.stringify(call)}\n`));
    socket.on('data', (chunk: string) => {
      text += chunk;
      const end = text.indexOf('\n');
      if (end < 0) return void (text.length > ANSWER_LIMIT && refuse());
      try {
        const value = JSON.parse(text.slice(0, end)) as { allow?: unknown; message?: unknown };
        finish({
          allow: value.allow === true,
          ...(typeof value.message === 'string' ? { message: value.message } : {}),
        });
      } catch {
        refuse();
      }
    });
    socket.on('error', refuse);
    socket.on('close', refuse);
  });
}

/** The answer to one `session/request_permission`. */
export async function answerPermission(
  request: RequestPermissionRequest,
  context: PermissionContext,
): Promise<RequestPermissionResponse> {
  const { options, toolCall } = request;
  const id = toolCall.toolCallId;
  const call = context.memory.note(toolCall);
  if (context.signal.aborted) {
    context.decided({ id, outcome: 'cancelled', by: 'studio' });
    return CANCELLED;
  }
  if (checkCall([...call.inputs, call.content, call.locations], context).result !== 'ok') {
    context.decided({ id, outcome: 'refused', by: 'rule' });
    return pickOption(options, false);
  }
  const shaped = studioCall(call, context.cwd, context.quirk);
  const ask = options.some((option) => option.kind === 'allow_once');
  const answer = ask
    ? await askStudio(context.channel, shaped, context.signal, context.timeout)
    : { allow: false };
  if (!answer) {
    context.decided({ id, outcome: 'cancelled', by: 'studio', tool: shaped.tool });
    return CANCELLED;
  }
  if (!answer.allow && answer.message) context.reason(answer.message);
  const picked = pickOption(options, answer.allow);
  const outcome =
    picked.outcome.outcome === 'cancelled' ? 'cancelled' : answer.allow ? 'allowed' : 'refused';
  context.decided({ id, outcome, by: 'studio', tool: shaped.tool });
  const mode = shaped.tool === 'mode' ? shaped.input.mode : undefined;
  if (outcome === 'allowed' && typeof mode === 'string' && mode) context.modeAllowed?.(mode);
  return picked;
}
