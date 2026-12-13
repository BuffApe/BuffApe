import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Level } from '@buffcore/contracts/workbench';
import { effectiveLevel, effectiveNeverAsk } from '../../agents-file.ts';
import { hostLaunched } from './host-launched.ts';
import { limitText } from './limit-text.ts';
import { type AskTurn, askPerson } from './permission-ask.ts';
import {
  openPermissionChannel,
  type PermissionAnswer,
  type PermissionCall,
} from './permission-channel.ts';
import { isPlanning } from './permissions.ts';
import { chatError } from './prompt.ts';
import type { Active } from './turn-state.ts';

/** What one Claude launch needs from the studio beyond its step's rules. */
export interface TurnGuard {
  level: Level;
  neverAsk: boolean;
  /**
   * Settings with the limits hook; absent on planning below Autopilot, which disables every hook,
   * and when the host's launcher starts the turn (host-launched.ts): the host applies the limits.
   */
  settings?: string;
  /** The host's launcher starts this turn: no settings, MCP config or prompt tool, ever. */
  host?: boolean;
  /** The MCP config that serves the permission prompt tool; absent where `settings` is. */
  mcp?: string;
  /** The rules this launch passed to `--allowedTools`, filled by the arguments. */
  allowed: string[];
  /** Values a Windows launch may quote for this launch only. */
  args: Set<string>;
  close: () => void;
}

const live = new Set<TurnGuard>();
/** A value only an open launch's own guard wrote into its arguments. */
export const guardArgument = (arg: string) => [...live].some((guard) => guard.args.has(arg));

/** A launch outside a chat (a fresh read) may quote its own code-owned values while it runs. */
export function launchArguments(args: readonly string[]): () => void {
  const guard: TurnGuard = {
    level: 'lead',
    neverAsk: false,
    allowed: [],
    args: new Set(args),
    close: () => live.delete(guard),
  };
  live.add(guard);
  return guard.close;
}

const script = (name: string) => {
  const suffix = import.meta.url.endsWith('.ts') ? 'ts' : 'js';
  return fileURLToPath(new URL(`./${name}.${suffix}`, import.meta.url)).replaceAll('\\', '/');
};

/** Never ask (Skip permission prompts), at any level: no call waits for the person. */
const skipsAsks = (guard: Pick<TurnGuard, 'level' | 'neverAsk'>) => guard.neverAsk;

/**
 * The studio's answer to a call the launch asks about. With Never ask the limits hook asks about
 * nothing (never-ask.ts), so a call that still reaches here is one Claude Code itself holds for a
 * person: it is refused without a card, and the agent hears why.
 */
export function guardAnswer(
  guard: Pick<TurnGuard, 'level' | 'neverAsk'>,
  turn: AskTurn,
  call: PermissionCall,
  closed: AbortSignal,
): Promise<PermissionAnswer> {
  if (!skipsAsks(guard)) return askPerson(turn, call, closed);
  return Promise.resolve({
    allow: false,
    message: limitText('limits.never.asked', { parts: call.tool.slice(0, 80) }),
  });
}

/**
 * Opens a Claude launch's guard: the level and "Never ask" read now, and the limits hook in a
 * settings file and the permission tool's channel, in a folder of the launch's own that closes
 * with it. The hook runs before every call at every level, Never ask included; only planning below
 * Autopilot without Never ask, which runs `dontAsk` with every hook off, gets neither (deny rules
 * hold its limits), and no turn of a product whose host launches its turns, as in 0.8.41 (the host
 * applies them).
 */
export function openTurnGuard(run: Active, root: string, save: () => void): TurnGuard {
  const guard: TurnGuard = {
    level: effectiveLevel(root),
    neverAsk: effectiveNeverAsk(root),
    allowed: [],
    args: new Set(),
    close: () => {},
  };
  live.add(guard);
  if (hostLaunched(root)) guard.host = true;
  if (guard.host || (isPlanning(run.chat.work) && guard.level !== 'auto' && !guard.neverAsk)) {
    guard.close = () => live.delete(guard);
    return guard;
  }
  const node = process.execPath.replaceAll('\\', '/');
  const hook = script('limits-hook');
  const tool = script('permission-tool');
  if ([node, hook, tool].some((path) => /["%!\r\n]/.test(path))) {
    live.delete(guard);
    throw chatError('chat.invalid');
  }
  const folder = mkdtempSync(join(tmpdir(), 'ape-turn-'));
  const closed = new AbortController();
  const turn: AskTurn = {
    chat: run.chat,
    folder: run.tree,
    allowed: guard.allowed,
    product: root,
    save,
  };
  const channel = openPermissionChannel((call) => guardAnswer(guard, turn, call, closed.signal));
  guard.settings = join(folder, 'settings.json');
  guard.mcp = join(folder, 'mcp.json');
  // The work and the level are code-owned words: the hook holds some limits only on some turns.
  // The product's root places the approval records; a root a command line can't quote is left out.
  const product = resolve(root).replaceAll('\\', '/');
  const place = /["%!$`\r\n]/.test(product) ? '' : ` "${product}"`;
  const asking = skipsAsks(guard) ? 'never' : 'asks';
  const command = `"${node}" "${hook}" ${run.chat.work} ${guard.level} ${asking}${place}`;
  writeFileSync(
    guard.settings,
    JSON.stringify({
      // Flag settings outrank the product's own, so a product file cannot switch the hook off.
      disableAllHooks: false,
      hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command, timeout: 30 }] }] },
    }),
  );
  writeFileSync(
    guard.mcp,
    JSON.stringify({
      mcpServers: { ape_permission: { type: 'stdio', command: node, args: [tool, channel.path] } },
    }),
  );
  run.asks = turn;
  guard.close = () => {
    live.delete(guard);
    closed.abort();
    channel.close();
    if (run.asks === turn) delete run.asks;
    rmSync(folder, { recursive: true, force: true });
  };
  return guard;
}
