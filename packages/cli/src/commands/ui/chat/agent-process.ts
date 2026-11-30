import type { ChildProcess } from 'node:child_process';
import { stopTree } from '../runner.ts';
import {
  childFacts,
  currentFacts,
  type ProcessIdentity,
  processFacts,
  sameProcess,
  type TurnProcess,
} from './process-facts.ts';
import { isShellChild } from './shims.ts';

const tracked = new WeakMap<ChildProcess, TurnProcess>();
const ending = new WeakMap<ChildProcess, Promise<boolean>>();

/** The agent's own identity: a wrapper that cannot be read yet (slow, under load) is asked again. */
export async function agentProcess(
  child: ChildProcess,
  facts: {
    parent: typeof processFacts;
    children: typeof childFacts;
    sleep?: (ms: number) => Promise<void>;
  } = {
    parent: processFacts,
    children: childFacts,
  },
): Promise<(ProcessIdentity & { shell?: ProcessIdentity }) | null | undefined> {
  const sleep = facts.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const shell = isShellChild(child);
  // Only a live handle proves its pid: once Node has seen the exit, a pid that reads back as alive
  // may belong to a stranger, so it is never taken as the wrapper.
  const gone = () => typeof child.exitCode === 'number' || Boolean(child.signalCode);
  let parent = await facts.parent(child.pid as number);
  for (let again = 0; again < 2; again += 1) {
    if (parent && gone()) return shell ? undefined : null;
    if (parent !== undefined) break;
    await sleep(500);
    parent = await facts.parent(child.pid as number);
  }
  if (parent && gone()) return shell ? undefined : null;
  if (!shell) return parent;
  if (!parent) return undefined;
  const agent = await facts.children(parent);
  return agent ? { ...agent, shell: parent } : undefined;
}

export function rememberProcess(child: ChildProcess, record: TurnProcess): void {
  tracked.set(child, record);
}

/** Prefer the proven wrapper's whole tree; re-prove the agent too in case its wrapper is gone. */
export async function stopProcesses(record: TurnProcess, stop = stopTree): Promise<void> {
  for (const identity of [record.shell, record]) {
    if (identity && sameProcess(await currentFacts(identity, true), identity))
      stop({ pid: identity.pid } as ChildProcess, true, true);
  }
}

/** Our live child's handle proves its PID even in Node's synchronous exit handler. */
export function stopChild(
  child: ChildProcess,
  stop = stopTree,
  force?: boolean,
): Promise<void> | undefined {
  const record = tracked.get(child);
  if (
    (child.exitCode === null && !child.signalCode) ||
    (!record?.shell && force && process.platform !== 'win32')
  ) {
    if (force === undefined) stop(child, true);
    else stop(child, true, force);
  }
  if (record?.shell) return stopProcesses(record, stop);
}

/** A wrapper closing is not evidence that its agent has finished. */
export function finishChild(child: ChildProcess, stop = stopTree): Promise<boolean> | undefined {
  const record = tracked.get(child);
  if (!record?.shell) return;
  const pending = ending.get(child);
  if (pending) return pending;
  const finished = stopProcesses(record, stop)
    .then(async () => {
      const current = await currentFacts(record, true);
      return current !== undefined && !sameProcess(current, record);
    })
    .finally(() => ending.delete(child));
  ending.set(child, finished);
  return finished;
}
