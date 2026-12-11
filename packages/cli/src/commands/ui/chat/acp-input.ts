/**
 * An ACP turn's launch, end and stop. The launch is the bridge run by the studio's Node with one
 * argument, the spec file; the prompt goes to its stdin as plain text and images only in the spec.
 * Once the bridge and the agent's whole tree have exited, the after-turn check runs, once however
 * many wait for it (the turn's end, a stop while it opened, a shutdown): a failed check fails the
 * turn and its lines reach the chat. A stop signals the bridge (on Windows through the stop relay),
 * waits for its stop sequence (about 6 s), then kills its tree and reaps.
 */
import type { ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import type { Repo } from '../../agents-verified.ts';
import { MAIN_REF } from '../../main-ref.ts';
import type { stopTree } from '../runner.ts';
import {
  ACP_BRIDGE,
  type AcpRun,
  acpTurnAdapter,
  openAcpTurn,
  reapLeftAgents,
  writeAcpSpec,
} from './acp-launch.ts';
import { stdinInput } from './attachments.ts';
import { isAcpAgent } from './defs.ts';

export { isAcpAgent };

import { blockAuthority } from './acp-hold.ts';
import { scrubLaunchIds } from './launch-ids.ts';
import { acpWords } from './parse-acp.ts';
import { composePrompt, t } from './prompt.ts';
import { message } from './store.ts';
import { checkTurn, type TurnCheck, turnCheckLines } from './turn-check.ts';
import { turnArgs } from './turn-input.ts';
import type { Active } from './turn-state.ts';

/** The chat's session field (workbench-chats.ts, `safeSession`). */
const SESSION = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
/** How long a stopped bridge has for its own stop sequence. */
export const STOP_GRACE = 6_000;

/** Prepares an ACP agent's turn (nothing for a direct agent); throws when it may not run. */
export async function openAcp(
  run: Active,
  root: string,
  repo: Repo | undefined,
  save: () => void,
): Promise<void> {
  if (isAcpAgent(run.chat.agent)) run.acp = await openAcpTurn(run, root, repo, save);
}

export function acpLaunchInput(run: Active, root: string, context: string) {
  try {
    return acpInput(run, root, context);
  } catch (error) {
    run.acp?.close();
    delete run.acp;
    throw error;
  }
}

function acpInput(run: Active, root: string, context: string) {
  const acp = run.acp as NonNullable<Active['acp']>;
  const adapter = acpTurnAdapter(run);
  let chosen: { model?: string; effort?: string; session?: string } = {};
  const capture = {
    ...adapter,
    buildArgs: (options: typeof chosen) => {
      chosen = options;
      return [];
    },
  };
  turnArgs(run, root, capture);
  const turn = run.firstMessage ?? run.chat.messages.length;
  const record = join(root, '.ape', 'chats', run.chat.id, `turn-${turn}.acp.jsonl`);
  const images = run.images.map(({ path, type }) => ({ path, type }));
  const specFile = writeAcpSpec(acp, chosen, images, record);
  const input = stdinInput(
    adapter.id,
    scrubLaunchIds(context) +
      (run.selection?.instructions ?? '') +
      composePrompt(run.chat, root, run.retryNotice ? run.accepted : undefined, run.locale),
    [],
  );
  return {
    adapter,
    input,
    examples: undefined,
    guard: undefined,
    spec: {
      program: 'pnpm' as const,
      args: ['exec', ACP_BRIDGE, specFile],
      json: true,
      env: undefined as NodeJS.ProcessEnv | undefined,
    },
  };
}

interface Result {
  code: number | null;
  failed?: boolean;
  done?: boolean;
  session?: string;
}

/** What authority reads depend on: main, the branch main's HEAD named, and `refs/replace/`. */
const authorityRef = (ref: string, branch: string) =>
  ref === MAIN_REF || (!!branch && ref === branch) || ref.startsWith('refs/replace/');

/**
 * A check that couldn't run or finish, refused anything (main left for a person included), or
 * found one of main's refs moved and left it as it was (alone, or with a path).
 */
export const refusedCheck = (check: TurnCheck | undefined, branch: string): boolean =>
  !check ||
  check.refused.length > 0 ||
  check.unfinished.length > 0 ||
  check.changedOutside.some((item) => authorityRef(item.split(':')[0] ?? '', branch));

const checks = new WeakMap<AcpRun, Promise<boolean>>();

/**
 * The turn's check, after the leftovers are reaped: run once, however many wait for it. True when
 * it fails the turn: a failed check, or a question refused on Autopilot with Never ask. A refused
 * check blocks the product (`refusedCheck`); the turn's studio side closes after it.
 */
export function checkAcp(run: Active, acp: AcpRun): Promise<boolean> {
  const known = checks.get(acp);
  if (known) return known;
  const checked = (async () => {
    try {
      const check = await checkTurn(acp.note, reapLeftAgents()).catch(() => undefined);
      for (const line of check ? turnCheckLines(check) : []) message(run.chat, 'system', line);
      // The product grants nothing until a person looks and restarts the studio (acp-hold.ts).
      if (refusedCheck(check, acp.note.refs.branch)) {
        blockAuthority(acp.spec.root);
        message(run.chat, 'system', t('chat.checkUnfinished'));
      }
      return !check || check.failed || acp.failed === true;
    } finally {
      acp.close();
    }
  })();
  checks.set(acp, checked);
  return checked;
}

/**
 * After the bridge closed: the check (`checkAcp`), which may fail the turn; a session id the chat
 * can't keep means the next turn starts fresh, with one notice.
 */
export async function settleAcp<T extends Result>(run: Active, result: T): Promise<T> {
  const acp = run.acp;
  if (!acp) return result;
  delete run.acp;
  let settled = result;
  if (await checkAcp(run, acp)) settled = { ...settled, failed: true };
  if (settled.session && !SESSION.test(settled.session)) {
    message(run.chat, 'system', acpWords('acp.line.freshNext'));
    settled = { ...settled, session: undefined };
  }
  return settled;
}

/** An engine's ACP turns, from their open until their check ends: a shutdown waits for each. */
export class AcpTurns {
  private readonly pending = new Set<Promise<unknown>>();

  private track<T>(work: Promise<T>): Promise<T> {
    this.pending.add(work);
    const done = () => void this.pending.delete(work);
    work.then(done, done);
    return work;
  }

  /**
   * Opens an ACP turn (`openAcp`; nothing for a direct agent). False when `ended` (a stop, a
   * closing studio) came meanwhile: then the turn is checked and must not start.
   */
  async open(
    run: Active,
    root: string,
    repo: Repo | undefined,
    save: () => void,
    ended: () => boolean,
  ): Promise<boolean> {
    if (!isAcpAgent(run.chat.agent)) return true;
    await this.track(openAcp(run, root, repo, save));
    const acp = run.acp;
    if (!acp || !ended()) return true;
    delete run.acp;
    await this.track(checkAcp(run, acp));
    return false;
  }

  /** The turn's end (`settleAcp`). */
  settle<T extends Result>(run: Active, result: T): Promise<T> {
    return this.track(settleAcp(run, result));
  }

  /** Checks each of `runs` still open, then waits for every open and check under way. */
  async drain(runs: Iterable<Active>): Promise<void> {
    for (const run of runs) if (run.acp) this.track(checkAcp(run, run.acp));
    while (this.pending.size) await Promise.allSettled([...this.pending]);
  }
}

const running = (child: ChildProcess) => child.exitCode === null && !child.signalCode;

/** Asks the bridge to stop: SIGTERM, or on Windows the relay's `stop` message (`acp-stop-relay.ts`). */
function signalBridge(child: ChildProcess, platform: NodeJS.Platform): boolean {
  try {
    if (platform !== 'win32') return child.kill('SIGTERM');
    return child.connected && child.send('stop');
  } catch {
    return false;
  }
}

/**
 * Stop: the bridge is signalled and has `grace` for its own stop sequence; then its whole tree is
 * killed, then the agents of bridges that are gone are reaped.
 */
export async function stopAcp(
  child: ChildProcess,
  kill: typeof stopTree,
  { grace = STOP_GRACE, platform = process.platform } = {},
): Promise<void> {
  if (running(child)) {
    const closed = new Promise<void>((done) => child.once('close', () => done()));
    if (signalBridge(child, platform))
      await Promise.race([closed, new Promise((done) => setTimeout(done, grace).unref())]);
    if (running(child)) kill(child, true, true);
  }
  await reapLeftAgents();
}
