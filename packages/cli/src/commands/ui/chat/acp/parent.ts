/**
 * Whether the process that started the bridge has gone, by pid and start time on every system:
 * a pid now held by another process counts as gone. Each check is a cheap signal-zero test; every
 * tenth also compares the start time (a native query), as does the first check whose identity
 * wasn't proven yet. Off Windows a changed parent pid is gone at once. Plain Node only.
 */
import {
  type Liveness,
  type ProcessFacts,
  type ProcessIdentity,
  processFacts,
  processState,
} from '../process-facts.ts';

export interface ParentHost {
  ppid: () => number;
  /** False only when the pid is certainly free. */
  alive: (pid: number) => boolean;
  facts: (pid: number) => Promise<ProcessFacts>;
  state: (record: ProcessIdentity) => Promise<Liveness>;
}

const signalAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
};

const native: ParentHost = {
  ppid: () => process.ppid,
  alive: signalAlive,
  facts: processFacts,
  state: (record) => processState(record),
};

const FULL_EVERY = 10;

/** A check to call once a second; it resolves true once the parent has gone. */
export function parentCheck(parent: number, host: ParentHost = native): () => Promise<boolean> {
  let identity: ProcessIdentity | null = null;
  let gone = false;
  let ticks = 0;
  const proving = host.facts(parent).then(
    (facts) => {
      if (facts === null) gone = true;
      else if (facts) identity = facts;
    },
    () => undefined,
  );
  const check = async (): Promise<boolean> => {
    await proving;
    if (gone || host.ppid() !== parent || !host.alive(parent)) return true;
    ticks += 1;
    if (ticks % FULL_EVERY !== 0) return false;
    if (!identity) {
      const facts = await host.facts(parent).catch(() => undefined);
      if (facts) identity = facts;
      return facts === null;
    }
    return (await host.state(identity)) === 'gone';
  };
  return async () => {
    gone = gone || (await check());
    return gone;
  };
}
