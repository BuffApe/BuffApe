import type { Chat } from '@buffcore/contracts/workbench';
import {
  claudeDenied,
  claudeLinked,
  claudeRules,
  isPlanning,
  PLANNING_SETTINGS,
} from './permissions.ts';
import { PLANNING_LIMITS } from './planning-limits.ts';
import { enclosingSecrets, homeSecret, SECRET_FOLDERS } from './secret-folders.ts';
import { stepRules } from './step-rules.ts';
import type { TurnGuard } from './turn-guard.ts';
import { verificationRules } from './verification.ts';

/** The permission prompt tool's name: the studio's MCP server `ape_permission`, tool `ask`. */
export const PROMPT_TOOL = 'mcp__ape_permission__ask';

/** Deny rules hold in every mode, bypass included: the file tools never read these folders. */
export const SECRET_READS = [...SECRET_FOLDERS].map((folder) => `Read(//**/${folder}/**)`);

/**
 * The turn's secret-folder denies. A folder name the turn's own folder lies in (a product kept
 * under `secrets/`) is denied inside the product and in the person's home only, as the limits
 * hook counts it; every other name is denied anywhere.
 */
export function secretReads(folder: string): string[] {
  const enclosing = enclosingSecrets(folder);
  if (!enclosing.length) return SECRET_READS;
  return [...SECRET_FOLDERS].flatMap((name) =>
    enclosing.includes(name)
      ? [`Read(./**/${name}/**)`, ...(homeSecret(name, folder) ? [`Read(~/${name}/**)`] : [])]
      : [`Read(//**/${name}/**)`],
  );
}

/**
 * The turn's permission mode. "Never ask" (Skip permission prompts, on by default) runs
 * `bypassPermissions` at every level, planning included; without it, Autopilot runs Claude's
 * `auto` (its classifier decides). Below Autopilot without it, in a launch without a guard, and at
 * every level of a host-launched turn (0.8.41's modes), planning runs `dontAsk` (it writes plan/
 * only, with two commands) and every other work accepts edits and asks.
 */
export function permissionMode(
  work: Chat['work'],
  guard?: Pick<TurnGuard, 'level' | 'neverAsk' | 'host'>,
) {
  if (guard && !guard.host) {
    if (guard.neverAsk) return 'bypassPermissions';
    if (guard.level === 'auto') return 'auto';
  }
  return isPlanning(work) ? 'dontAsk' : 'acceptEdits';
}

/** Claude's permission flags for one turn, spliced in after the fixed start arguments. */
export function claudePermissions(
  args: string[],
  work: Chat['work'],
  product: string,
  folder: string,
  verification: readonly string[],
  guard?: TurnGuard,
): void {
  if (guard?.host) {
    hostLaunchedPermissions(args, work, product, folder, verification, guard);
    return;
  }
  const linked = claudeLinked(product);
  const mode = permissionMode(work, guard);
  // dontAsk turns disable every hook, the limits hook included: deny rules hold their limits.
  const unhooked = mode === 'dontAsk';
  const asks =
    guard?.settings && guard.mcp
      ? ['--settings', guard.settings, '--mcp-config', guard.mcp, '--permission-prompt-tool']
      : [];
  args.splice(
    5,
    0,
    '--permission-mode',
    mode,
    ...(unhooked ? ['--settings', PLANNING_SETTINGS] : []),
    ...(asks.length ? [...asks, PROMPT_TOOL] : []),
  );
  // Autopilot and Never ask have no step list, planning included: the classifier decides, or
  // everything runs but the limits. Planning's edits outside plan/ are still held by the save.
  const open = mode === 'auto' || mode === 'bypassPermissions';
  const allowed = [
    ...(open ? [] : claudeRules(work, folder)),
    ...verificationRules(verification),
    ...(asks.length ? stepRules(product, work) : []),
    ...linked.allowed,
  ];
  if (allowed.length) args.push('--allowedTools', ...allowed);
  // The tool answers permission requests only: the model never sees it as a tool of its own.
  const denied = [
    ...claudeDenied(work, open),
    ...linked.denied,
    ...(guard ? secretReads(folder) : []),
    ...(guard && unhooked ? PLANNING_LIMITS : []),
    ...(asks.length ? [PROMPT_TOOL] : []),
  ];
  if (denied.length) args.push('--disallowedTools', ...denied);
  if (!guard) return;
  guard.allowed.splice(0, guard.allowed.length, ...allowed);
  for (const arg of [...asks, PROMPT_TOOL, ...allowed, ...denied]) guard.args.add(arg);
}

/** Allow rules added since 0.8.41, left out of a host-launched turn. */
const SINCE_0841 = new Set(['Bash(pnpm format)', 'PowerShell(pnpm format)']);

/**
 * A host-launched turn's flags, exactly as 0.8.41 built them (its launcher accepts only that
 * policy): `dontAsk` with hooks off for planning, else `acceptEdits`, at every level, Autopilot
 * and Never ask included; the step's allow list and 0.8.41's deny list. The host applies the limits.
 */

function hostLaunchedPermissions(
  args: string[],
  work: Chat['work'],
  product: string,
  folder: string,
  verification: readonly string[],
  guard: TurnGuard,
): void {
  const linked = claudeLinked(product);
  const mode = permissionMode(work, guard);
  args.splice(
    5,
    0,
    '--permission-mode',
    mode,
    ...(mode === 'dontAsk' ? ['--settings', PLANNING_SETTINGS] : []),
  );
  const allowed = [
    ...claudeRules(work, folder).filter((rule) => !SINCE_0841.has(rule)),
    ...verificationRules(verification),
    ...linked.allowed,
  ];
  args.push('--allowedTools', ...allowed);
  const denied = [...claudeDenied(work), ...linked.denied];
  if (denied.length) args.push('--disallowedTools', ...denied);
  guard.allowed.splice(0, guard.allowed.length, ...allowed);
  for (const arg of [...allowed, ...denied]) guard.args.add(arg);
}
