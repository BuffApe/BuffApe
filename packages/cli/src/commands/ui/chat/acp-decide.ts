/**
 * The studio's answer to one ACP call (the bridge's `StudioCall`), through the same rules a
 * direct agent's call meets: a limit (`limits.ts`) is refused at every level; a write to a guarded
 * file, the studio's records or an agent settings folder outside the coding, tests and fixes
 * worktrees is refused; inside the kind of work's list (its commands, the step's kept rules, its
 * write scope, reads in the turn's folder) is allowed once. With Never ask (Skip permission prompts,
 * on by default, at any level) anything else that crosses no limit is allowed once too, but for a
 * write inside the product beyond the work's scope (the after-turn check would undo it and fail
 * the turn) and a kind the studio can't read, both refused; a limit that would ask runs or is
 * refused as the Claude hook answers it (never-ask.ts). Without it, it goes to the person's card
 * (`askPerson`). Questions and mode changes always go to the person; on
 * Autopilot with Never ask they are refused and fail the turn.
 * "Always allow" stays the studio's own kept rule: the agent only ever hears allow once or reject.
 */
import { isAbsolute, relative, resolve } from 'node:path';
import type { Chat, Level } from '@buffcore/contracts/workbench';
import { commandParts, type Shell } from './command-parts.ts';
import { crossedLimit, limitReason, limitText } from './limits.ts';
import { neverAskLimit } from './never-ask.ts';
import { type AskTurn, askPerson, ruleAllows } from './permission-ask.ts';
import type { PermissionAnswer, PermissionCall } from './permission-channel.ts';
import { claudeRules } from './permissions.ts';
import { stepRules } from './step-rules.ts';
import { guardFor, SCOPES, studioRecord } from './turn-check-paths.ts';

const SHELLS = new Map<string, Shell>([
  ['Bash', 'bash'],
  ['PowerShell', 'powershell'],
]);

export interface AcpDecider {
  work: Chat['work'];
  /** The product's main checkout. */
  root: string;
  /** The turn's folder. */
  folder: string;
  level: Level;
  neverAsk: boolean;
  /** True once the turn runs at most at Guide (an agent that may act without asking). */
  capped: () => boolean;
  ask: AskTurn;
  closed: AbortSignal;
  /** A question or mode change refused on Autopilot with Never ask: the turn fails. */
  fail: () => void;
  /** The card's deadline; the person's usual half hour unless a test says otherwise. */
  wait?: number;
}

type Verdict = { allow: true } | { allow: false; message: string } | 'outside';

const refuse = (part: string): { allow: false; message: string } => ({
  allow: false,
  message: limitText('limits.refused', { parts: part }),
});

/** A relative path inside the folder, with `/`; null when it leads outside. */
function inside(folder: string, path: string): string | null {
  const part = relative(folder, resolve(folder, path));
  if (part === '' || isAbsolute(part) || part === '..' || part.startsWith(`..${'/'}`)) return null;
  if (part.startsWith('..\\')) return null;
  return part.split('\\').join('/');
}

function paths(input: Record<string, unknown>): string[] {
  const list = Array.isArray(input.paths) ? input.paths : [];
  return [input.file_path, ...list].filter((path): path is string => typeof path === 'string');
}

function editVerdict(input: Record<string, unknown>, d: AcpDecider): Verdict {
  const named = paths(input);
  if (!named.length) return 'outside';
  const guard = guardFor(d.work, d.folder !== d.root);
  let outside = false;
  for (const path of named) {
    const rel = inside(d.folder, path);
    if (rel === null) {
      // Under Never ask a write elsewhere in the product (main's checkout, from a change's tree)
      // is refused: nobody is asked, and the after-turn check would undo it and fail the turn.
      if (d.neverAsk && inside(d.root, path) !== null) return refuse(path);
      outside = true;
      continue;
    }
    if (guard.path(rel) || studioRecord(rel)) return refuse(path);
    if (SCOPES[d.work](rel)) continue;
    // Under Never ask nobody is asked: a write the after-turn check would undo, failing the turn,
    // is refused now instead.
    if (d.neverAsk) return refuse(path);
    outside = true;
  }
  return outside ? 'outside' : { allow: true };
}

function readVerdict(input: Record<string, unknown>, d: AcpDecider): Verdict {
  const named = paths(input);
  return named.length && named.every((path) => inside(d.folder, path) !== null)
    ? { allow: true }
    : 'outside';
}

function shellVerdict(tool: string, input: Record<string, unknown>, d: AcpDecider): Verdict {
  const command = typeof input.command === 'string' ? input.command : '';
  const parts = commandParts(command, SHELLS.get(tool) as Shell);
  const rules = [...claudeRules(d.work, d.folder), ...stepRules(d.root, d.work)];
  return parts.length && parts.every((part) => ruleAllows(rules, tool, part))
    ? { allow: true }
    : 'outside';
}

/**
 * The call's input once for each path it names: the limits read one path per field, and an ACP
 * read or edit can name several (`paths`).
 */
function eachPath(input: Record<string, unknown>): Record<string, unknown>[] {
  const list = Array.isArray(input.paths) ? input.paths : [];
  return [
    input,
    ...list
      .filter((path): path is string => typeof path === 'string')
      .map((path) => ({ ...input, file_path: path })),
  ];
}

/** What the rules alone say about a call: allowed, refused, or outside them. */
export function ruleVerdict(call: PermissionCall, d: AcpDecider): Verdict {
  const input = (call.input ?? {}) as Record<string, unknown>;
  if (call.tool === 'question' || call.tool === 'mode') return 'outside';
  const turn = { work: d.work, level: d.level, ...(d.neverAsk ? { neverAsk: true } : {}) };
  const limits = eachPath(input).map((each) => crossedLimit(call.tool, each, d.folder, turn));
  // A refusal for any path wins over a limit that would ask.
  const limit = limits.find((one) => one?.decision === 'deny') ?? limits.find(Boolean);
  if (limit?.decision === 'deny') return { allow: false, message: limitReason(limit) };
  // Under Never ask a limit that would ask runs or is refused, as the Claude hook answers it.
  if (limit && d.neverAsk) {
    const refused = neverAskLimit(limit);
    return refused ? { allow: false, message: refused.reason } : { allow: true };
  }
  if (limit) return 'outside';
  if (SHELLS.has(call.tool)) return shellVerdict(call.tool, input, d);
  if (call.tool === 'Edit') return editVerdict(input, d);
  if (call.tool === 'Read') return readVerdict(input, d);
  return 'outside';
}

/** The studio's answer to one call from the bridge. */
export async function decideAcpCall(
  call: PermissionCall,
  d: AcpDecider,
): Promise<PermissionAnswer> {
  const verdict = ruleVerdict(call, d);
  if (verdict !== 'outside') return verdict;
  const question = call.tool === 'question' || call.tool === 'mode';
  // Never ask (Skip permission prompts), at any level: a call that crosses no limit runs, and one
  // the studio can't read (a kind it doesn't know) is refused, since nobody is asked.
  if (d.neverAsk && !question) {
    if (call.tool !== 'unknown') return { allow: true };
    const kind = (call.input as { kind?: unknown } | undefined)?.kind;
    return refuse(typeof kind === 'string' && kind ? kind.slice(0, 80) : call.tool);
  }
  // On Autopilot with Never ask nobody answers a question or a mode change: the turn fails.
  if (question && d.level === 'auto' && d.neverAsk && !d.capped()) {
    d.fail();
    return { allow: false, message: limitText('limits.refused', { parts: call.tool }) };
  }
  return askPerson(d.ask, call, d.closed, d.wait);
}
