/**
 * The agent's own process for one bridge run: started without a shell, with only the allowed
 * environment, its stderr's end kept for the record, its descendants noted (`tree.ts`); and
 * killed with its whole tree: the studio's own `stopTree` while it lives (taskkill /T on
 * Windows, its process group elsewhere), then every noted process still proven, and its live
 * descendants (`tree.ts`).
 * Plain Node only.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { stopTree } from '../../runner.ts';
import type { AcpSpec } from './spec.ts';
import { type TreeHost, type TreeWatch, watchTree } from './tree.ts';

/** How much of stderr is kept while the agent runs. */
const STDERR_KEPT = 16 * 1024;

export interface Agent {
  child: ChildProcess;
  /** Resolves once the process has gone (or could not start). */
  gone: Promise<void>;
  stderr(): string;
  tree: TreeWatch;
}

export function spawnAgent(
  spec: AcpSpec,
  env: Record<string, string>,
  treePoll?: number,
  treeHost?: TreeHost,
): Agent {
  const child = spawn(spec.command, spec.args, {
    cwd: spec.cwd,
    env,
    shell: false,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    // Its own group off Windows, so the whole tree can be killed.
    detached: process.platform !== 'win32',
  });
  // A write to an agent that has gone is a crash the turn reports, never an uncaught error.
  child.stdin?.on('error', () => undefined);
  let stderr = '';
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-STDERR_KEPT);
  });
  const gone = new Promise<void>((done) => {
    child.once('error', () => done());
    child.once('close', () => done());
  });
  const tree = watchTree(child.pid, treePoll, process.platform, treeHost);
  return { child, gone, stderr: () => stderr, tree };
}

/**
 * The agent's stdin closed, then its whole tree killed: listed first, then its group (or
 * `taskkill /T`), then what the list and the notes still prove (`tree.ts`). Resolves false when
 * the last list failed.
 */
export async function killAgent(agent: Agent): Promise<boolean> {
  const { child } = agent;
  child.stdin?.end();
  return agent.tree.kill(() => {
    // On Windows never a tree kill by the pid of an agent already gone: it may be another's now.
    // Elsewhere its group outlives it, and a group's id is never reused while the group lives.
    const alive = child.exitCode === null && child.signalCode === null;
    if (child.pid && (alive || process.platform !== 'win32')) stopTree(child, true, true);
  });
}
