import { randomUUID } from 'node:crypto';
import type { Chat } from '@buffcore/contracts/workbench';
import { commandParts, partProgram, type Shell } from './command-parts.ts';
import { crossedLimit, type Limit, limitReason, limitText } from './limits.ts';
import type { PermissionAnswer, PermissionCall } from './permission-channel.ts';
import { stepRules, storableRule } from './step-rules.ts';
import { message } from './store.ts';
import { lineText } from './stream-text.ts';

export type AskAnswer = 'once' | 'always' | 'deny';

/** The card a paused turn shows, and how the route answers it. Private to the launch. */
export interface PendingAsk {
  id: string;
  /** The exact rules "Always allow in this step" keeps; empty when only Allow once is offered. */
  rules: string[];
  answer: (answer: AskAnswer) => void;
}

export interface AskTurn {
  chat: Chat;
  /** The turn's folder: where the agent's relative paths point. */
  folder: string;
  /** The step's rules this launch passed to `--allowedTools`. */
  allowed: readonly string[];
  /** The product whose step list Always allow writes: read again for each call. */
  product?: string;
  save: () => void;
  asking?: PendingAsk;
  queue?: Promise<unknown>;
}

const SHELLS = new Map<string, Shell>([
  ['Bash', 'bash'],
  ['PowerShell', 'powershell'],
]);
export const ASK_WAIT = 30 * 60_000;
/** The chat contract's caps on the card's stored text (workbench-chats.ts). */
const COMMAND_CAP = 2000;
const PART_CAP = 300;
/** A here-document's body follows its first line: a one-line rule can't name the whole call. */
const HEREDOC = /<<-?\s*['"\\]?[A-Za-z_]/;

/** A step rule (`Bash(cmd)` exact, `Bash(cmd:*)` the command and its arguments) allowing the part. */
export function ruleAllows(rules: readonly string[], tool: string, part: string): boolean {
  return rules.some((rule) => {
    if (!rule.startsWith(`${tool}(`) || !rule.endsWith(')')) return false;
    const body = rule.slice(tool.length + 1, -1);
    if (!body.endsWith(':*')) return part === body;
    const prefix = body.slice(0, -2);
    return part === prefix || part.startsWith(`${prefix} `);
  });
}

/** Text the card stores, never longer than its cap and never empty. */
export const shortened = (text: string, cap: number) =>
  !text ? '?' : text.length > cap ? `${text.slice(0, cap - 1)}…` : text;

function describe(call: PermissionCall): string {
  const input = (call.input ?? {}) as Record<string, unknown>;
  // An ACP agent's mode change names the mode it would switch to.
  if (call.tool === 'mode')
    return lineText('chat.ask.switchMode', {
      mode: typeof input.mode === 'string' && input.mode ? input.mode : '?',
    });
  const target = [
    call.excerpt,
    input.command,
    input.file_path,
    input.path,
    input.url,
    input.mode,
    input.pattern,
  ].find((value): value is string => typeof value === 'string' && value.length > 0);
  const text = SHELLS.has(call.tool) ? (target ?? '') : `${call.tool} ${target ?? ''}`.trim();
  return text || call.tool;
}

/** What the card says and what Always allow would keep, from the call alone. */
export function askCard(call: PermissionCall, turn: Pick<AskTurn, 'folder' | 'allowed'>) {
  const whole = describe(call);
  const shell = SHELLS.get(call.tool);
  const parts = shell ? commandParts(whole, shell) : [];
  const outside = parts.filter((part) => !ruleAllows(turn.allowed, call.tool, part));
  const named = outside.length ? outside : parts;
  const rules = outside.map((part) => `${call.tool}(${part})`);
  const limit = crossedLimit(call.tool, call.input, turn.folder);
  // A command a rule can name exactly: no limit, no here-document, not cut short.
  const nameable = !!shell && !limit && whole.length <= COMMAND_CAP && !HEREDOC.test(whole);
  const once = !nameable || !rules.length || !rules.every(storableRule);
  return {
    nameable,
    command: shortened(whole, COMMAND_CAP),
    limit,
    outside,
    inside: parts.filter((part) => !outside.includes(part)),
    parts: [...new Set(named.map((part) => shortened(partProgram(part), PART_CAP)))].slice(0, 20),
    rules: once ? [] : rules,
  };
}

/** Why the card asks when the limits could not vouch for the command, as the chat stores it. */
const unsureOf = (limit: Limit | undefined) =>
  limit?.kind === 'unsure' && limit.unsure
    ? {
        unsure: {
          why: limit.unsure,
          ...(limit.mention ? { mention: shortened(limit.mention, 80) } : {}),
        },
      }
    : {};

/** The sentence the agent reads when the person says no, or nobody answers. */
function refusal(card: ReturnType<typeof askCard>, answer: AskAnswer | 'ended'): string {
  const parts = (card.parts.length ? card.parts : [card.command]).join('`, `');
  if (answer === 'ended') return limitText('limits.ended', { parts });
  if (card.limit) return limitReason(card.limit);
  return card.inside.length
    ? limitText('limits.outside', { parts, allowed: card.inside.join('`, `') })
    : limitText('limits.refused', { parts });
}

/**
 * One call the permission tool hands over: the chat shows the card, the turn waits for the
 * person's answer (or the turn's end, or half an hour), and the agent hears the outcome. Calls
 * wait their turn, so a chat shows one card at a time.
 */
export function askPerson(
  turn: AskTurn,
  call: PermissionCall,
  closed: AbortSignal,
  wait = ASK_WAIT,
): Promise<PermissionAnswer> {
  const next = (turn.queue ?? Promise.resolve()).then(() => ask(turn, call, closed, wait));
  turn.queue = next.catch(() => undefined);
  return next;
}

/**
 * Always allow reaches the running launch too: the step's list is read again for each call, so a
 * command kept a moment ago (here or in another chat of this step) does not ask twice. Only exact
 * kept rules count, and only for a call a rule can name.
 */
function keptSince(turn: AskTurn, call: PermissionCall, card: ReturnType<typeof askCard>) {
  if (!turn.product || !card.nameable || !card.outside.length) return false;
  const kept = stepRules(turn.product, turn.chat.work);
  return card.outside.every((part) => ruleAllows(kept, call.tool, part));
}

async function ask(turn: AskTurn, call: PermissionCall, closed: AbortSignal, wait: number) {
  if (closed.aborted) return { allow: false, message: refusal(askCard(call, turn), 'ended') };
  const card = askCard(call, turn);
  // A limit is never the person's to allow: the hook refuses it first, and so does the card.
  if (card.limit?.decision === 'deny') return { allow: false, message: limitReason(card.limit) };
  if (keptSince(turn, call, card)) return { allow: true };
  const id = randomUUID();
  const answer = await new Promise<AskAnswer | 'ended'>((resolve) => {
    const timer = setTimeout(() => resolve('ended'), wait);
    timer.unref?.();
    const end = () => resolve('ended');
    closed.addEventListener('abort', end, { once: true });
    turn.asking = {
      id,
      rules: card.rules,
      answer: (value) => {
        clearTimeout(timer);
        closed.removeEventListener('abort', end);
        resolve(value);
      },
    };
    turn.chat.asking = {
      id,
      tool: call.tool.slice(0, 80) || '?',
      command: card.command,
      parts: card.parts,
      ...(card.rules.length ? {} : { once: true }),
      ...unsureOf(card.limit),
      at: new Date().toISOString(),
    };
    turn.save();
  });
  if (turn.asking?.id === id) delete turn.asking;
  if (turn.chat.asking?.id === id) delete turn.chat.asking;
  const line = { once: 'askOnce', always: 'askAlways', deny: 'askRefused', ended: 'askEnded' };
  message(turn.chat, 'system', lineText(`chat.lines.${line[answer]}`, { command: card.command }));
  turn.save();
  return answer === 'once' || answer === 'always'
    ? { allow: true }
    : { allow: false, message: refusal(card, answer) };
}
