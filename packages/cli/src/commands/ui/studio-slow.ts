import type { PlanFacts, StudioState } from '@buffcore/contracts/workbench';
import { agentLevels } from '../agents-file.ts';
import type { ChatEntry, ChatSummaries } from './chat/summaries.ts';
import { withPlacesFacts } from './places-change.ts';
import { readPlan } from './plan-files.ts';
import { type ReleaseProof, readReleaseProofAsync } from './release-fact.ts';
import type { UiRequest } from './routes.ts';
import { planningSaveFiles } from './save-route.ts';
import type { Shared } from './studio-facts.ts';
import { workFacts } from './worktrees.ts';

export type Request = Pick<UiRequest, 'hosted' | 'identity' | 'approval' | 'level'>;
export type Slow = {
  /** The worktrees and the plan with its places, which read the same worktrees. */
  work: { work: StudioState['work']; plan: PlanFacts };
  release: ReleaseProof;
  levels: Awaited<ReturnType<typeof agentLevels>>;
  unsaved: string[] | undefined;
  /** The chat list, read when a chat's file changed (never on a request). */
  chats: ChatEntry[];
  branch: string;
};

/**
 * The facts that run Git, read one way whether they are cached or not. What does not depend on the
 * viewer goes through `shared` (the running studio), so every viewer's refresh joins one read; the places (a signer) and
 * the unsaved files (a viewer's own) are read for the viewer.
 */
export function slowReaders(
  root: string,
  request: Request | undefined,
  chats: ChatSummaries,
  branchAt: (root: string) => Promise<string>,
  shared?: Shared,
): { [K in keyof Slow]: () => Promise<Slow[K]> } {
  const approval = Boolean(request?.approval);
  const once = <V>(key: string, run: () => Promise<V>) => (shared ? shared.read(key, run) : run());
  return {
    work: async () => {
      const [work, plan] = await once(`work:${approval}`, () =>
        Promise.all([workFacts(root, approval), readPlan(root, approval)]),
      );
      const person = request?.identity && {
        viewer: request.identity.viewer,
        hosted: request.hosted,
      };
      return { work, plan: await withPlacesFacts(root, plan, work, person) };
    },
    release: () => once('release', () => readReleaseProofAsync(root)),
    levels: () =>
      once(`levels:${Boolean(request?.level)}`, () =>
        agentLevels(root, Boolean(request?.level), true),
      ),
    chats: () => chats.read(),
    branch: () => once('branch', () => branchAt(root)),
    unsaved: () => planningSaveFiles(root, request?.hosted ? request.identity?.viewer : undefined),
  };
}

/** The display facts that keep their last good value for a bound after one failed or slow read. */
export const steadyFacts: (keyof Slow)[] = ['levels', 'unsaved'];

/**
 * A stale fact is shown as unknown, never as the healthy answer it last gave: the work (worktrees,
 * merges, the autopilot hold) is left out and the plan keeps its change list without places, the
 * release proof reads as unread, and the levels and the unsaved files are left out once the cache
 * lists them (the steady facts are not listed until their last good is older than the bound).
 */
export function unknownWhenStale(
  facts: Partial<Slow>,
  stale: readonly { fact: string }[],
): Partial<Slow> {
  const old = new Set(stale.map((entry) => entry.fact));
  const known = { ...facts };
  if (old.has('work') && known.work) {
    const { plan } = known.work;
    known.work = {
      work: undefined,
      plan: { ...plan, changes: plan.changes.map(({ places: _places, ...change }) => change) },
    };
  }
  if (old.has('release') && known.release) known.release = { unread: true };
  if (old.has('levels')) delete known.levels;
  if (old.has('unsaved')) delete known.unsaved;
  return known;
}
