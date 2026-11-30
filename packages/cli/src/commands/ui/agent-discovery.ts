import type { FoundAgent } from '@buffcore/contracts/workbench';
import { findAgents } from './chat/find.ts';
import type { Start } from './runner.ts';

// The existing CLI probes, cached per studio root. Only an explicit recheck replaces them, and a
// root never has more than one probe set running: concurrent calls share it (each probe set starts
// up to five agent CLIs), and a new one starts only after it settles.
const checks = new Map<string, Promise<FoundAgent[]>>();
const running = new Map<string, Promise<FoundAgent[]>>();
export function agentDiscovery(
  root: string,
  recheck = false,
  start?: Start,
): Promise<FoundAgent[]> {
  const cached = checks.get(root);
  if (cached && !recheck) return cached;
  const shared = running.get(root);
  if (shared) return shared;
  const done = () => {
    if (running.get(root) === probe) running.delete(root);
  };
  const probe: Promise<FoundAgent[]> = findAgents(start, root).then(
    (found) => {
      done();
      checks.set(root, Promise.resolve(found));
      return found;
    },
    (error: unknown) => {
      done();
      throw error;
    },
  );
  running.set(root, probe);
  return probe;
}
