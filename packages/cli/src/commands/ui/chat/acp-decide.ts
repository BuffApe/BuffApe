/**
 * The studio's answer to one ACP call (the bridge's `StudioCall`), through the same rules a
 * direct agent's call meets: a limit (`limits.ts`) is refused at every level; a write to a guarded
 * file, the studio's records or an agent settings folder outside the coding, tests and fixes
 * worktrees is refused; inside the kind of work's list (its commands, the step's kept rules, its
 * write scope, reads in the turn's folder) is allowed once. Anything else goes to the person's card
 * (`askPerson`), or on Autopilot with Never ask is refused without a card. Questions and mode
 * changes always go to the person; on Autopilot with Never ask they are refused and fail the turn.
 * "Always allow" stays the studio's own kept rule: the agent only ever hears allow once or reject.
 */
import { isAbsolute, relative, resolve } from 'node:path';
import type { Chat, Level } from '@buffcore/contracts/workbench';
import { commandParts, type Shell } from './command-parts.ts';
import { crossedLimit, limitReason, limitText } from './limits.ts';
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

const refuse = (part: string): Verdict => ({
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
      outside = true;
      continue;
    }
    if (guard.path(rel) || studioRecord(rel)) return refuse(path);
    if (!SCOPES[d.work](rel)) outside = true;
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

/** What the rules alone say about a call: allowed, refused, or outside them. */
export function ruleVerdict(call: PermissionCall, d: AcpDecider): Verdict {
  const input = (call.input ?? {}) as Record<string, unknown>;
  if (call.tool === 'question' || call.tool === 'mode') return 'outside';
  const limit = crossedLimit(call.tool, input, d.folder, { work: d.work, level: d.level });
  if (limit?.decision === 'deny') return { allow: false, message: limitReason(limit) };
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
  const autopilot = d.level === 'auto' && d.neverAsk && !d.capped();
  if (autopilot) {
    if (call.tool === 'question' || call.tool === 'mode') d.fail();
    return { allow: false, message: limitText('limits.refused', { parts: call.tool }) };
  }
  return askPerson(d.ask, call, d.closed, d.wait);
}
