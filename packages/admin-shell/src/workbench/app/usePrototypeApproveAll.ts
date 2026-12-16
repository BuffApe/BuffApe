import type { StudioState } from '@buffcore/contracts/workbench';
import { useEffect, useRef, useState } from 'react';
import type { SnapshotReply } from './prototype-snapshot.ts';

type PrototypeVersion = NonNullable<StudioState['versions']>[number]['versions'][number];

/** What one press of Approve is doing now; the bar says it in words. */
export type ApproveStage = 'save' | 'check' | 'record' | 'approve';
/** Why one press stopped before approving: the bar says it, and the person can press again. */
export type ApproveStop = 'failed' | 'servers' | 'linked' | 'save' | 'check' | 'record';

/** What the page gets: whether one press is under way, its step, and why the last one stopped. */
export interface OnePress {
  running: boolean;
  stage?: ApproveStage;
  stop?: ApproveStop;
  start: () => void;
}

export interface ApproveFacts {
  /** A save, a check, a version run or an approval is under way. */
  busy: boolean;
  reply?: SnapshotReply;
  versions: readonly PrototypeVersion[];
  /** Versions already approved: nothing more to do. A version waiting for signatures takes one more. */
  approved: readonly number[];
}
export type ApproveStep =
  | { wait: true }
  | { done: true }
  | { stop: ApproveStop }
  | { do: 'save' | 'check' | 'record'; key: string }
  | { do: 'approve'; key: string; version: number };

/**
 * The next thing one press of Approve does, from what the studio knows now: save the agent's
 * files, check every screen, record the version, approve it. A step already tried for the same
 * source that left things as they were stops, so a refusal never loops.
 */
export function approveStep(facts: ApproveFacts, tried: ReadonlySet<string>): ApproveStep {
  const { reply } = facts;
  if (facts.busy || !reply) return { wait: true };
  if (reply.linked) return { stop: 'linked' };
  if (reply.status === 'running') return { wait: true };
  if (reply.status === 'failed') return { stop: 'failed' };
  const { commit } = reply.source;
  const step = (name: 'save' | 'check' | 'record'): ApproveStep => {
    const key = `${name}:${commit}`;
    if (!tried.has(key)) return { do: name, key };
    // The first save may only list the files; the second saves that list (Record saves first).
    if (name !== 'check' && !tried.has(`${key}:again`)) return { do: name, key: `${key}:again` };
    return { stop: name };
  };
  if (reply.source.dirty) return step('save');
  // A version records the commit its snapshot proved; saving the version file moves the source on.
  const proven = reply.proof?.commit;
  const version = facts.versions.findLast(
    (entry) => entry.commit === commit || (!!proven && entry.commit === proven),
  )?.version;
  if (version) {
    if (facts.approved.includes(version)) return { done: true };
    // Approving is the last step: its own answer says approved, signed and waiting, or refused.
    const key = `approve:${version}`;
    return tried.has(key) ? { done: true } : { do: 'approve', key, version };
  }
  // A passing check waits for its own files (the screens) to be saved: Record saves them first.
  if (reply.recordable || reply.status === 'passed') return step('record');
  if (reply.status === 'serversNeeded') return { stop: 'servers' };
  return step('check');
}

export interface ApproveDoors {
  save: () => unknown;
  check: () => unknown;
  record: () => unknown;
  approve: (version: number) => unknown;
}

/** What the next step is decided from; a step waits until this moves, or its time is up. */
const factsPrint = (f: ApproveFacts) =>
  JSON.stringify([
    f.busy,
    f.reply?.status,
    f.reply?.source.commit,
    f.reply?.source.dirty,
    f.reply?.recordable,
    f.versions.length,
    f.approved.join(),
  ]);
/** How long a step's action may leave the facts as they were before it counts as refused. */
export const SETTLE_MS = 20_000;

/** One press runs every step in turn, each when the one before has settled. */
export function usePrototypeApproveAll(facts: ApproveFacts, doors: ApproveDoors, scope: string) {
  const [state, setState] = useState<{
    scope: string;
    on: boolean;
    stage?: ApproveStage;
    stop?: ApproveStop;
  }>({ scope, on: false });
  const [, wake] = useState(0);
  const tried = useRef(new Set<string>());
  // The step under way: until its action has answered and the facts have moved, nothing new starts.
  const settling = useRef<{ print: string; until: number; acting: boolean } | undefined>(undefined);
  const latest = useRef(doors);
  latest.current = doors;
  const current = state.scope === scope ? state : { scope, on: false };
  const print = factsPrint(facts);
  const hold = settling.current;
  const waiting = !!hold && (hold.acting || (hold.print === print && Date.now() < hold.until));
  if (hold && !waiting) settling.current = undefined;
  const next = current.on
    ? waiting
      ? { wait: true as const }
      : approveStep(facts, tried.current)
    : undefined;
  const key = next && 'key' in next ? next.key : next && Object.keys(next)[0];
  // biome-ignore lint/correctness/useExhaustiveDependencies: one action per new step.
  useEffect(() => {
    if (!next || 'wait' in next) return;
    if ('done' in next) return setState({ scope, on: false });
    if ('stop' in next) return setState({ scope, on: false, stop: next.stop });
    tried.current.add(next.key);
    setState({ scope, on: true, stage: next.do });
    const door = latest.current;
    const hold = { print, until: Date.now() + SETTLE_MS, acting: true };
    const last = next.do === 'approve';
    settling.current = hold;
    const acted = next.do === 'approve' ? door.approve(next.version) : door[next.do]();
    void Promise.resolve(acted)
      .catch(() => undefined)
      .finally(() => {
        hold.acting = false;
        hold.until = Date.now() + SETTLE_MS;
        if (last) setState((value) => (value.scope === scope ? { scope, on: false } : value));
        wake((n) => n + 1);
        setTimeout(() => wake((n) => n + 1), SETTLE_MS + 50);
      });
  }, [key, scope]);
  return {
    running: current.on,
    stage: current.on ? current.stage : undefined,
    stop: current.on ? undefined : 'stop' in current ? current.stop : undefined,
    start: () => {
      tried.current = new Set();
      settling.current = undefined;
      setState({ scope, on: true });
    },
  };
}
