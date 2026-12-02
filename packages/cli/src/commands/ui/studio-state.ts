import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  type FoundAgent,
  type StudioState,
  studioStateSchema,
} from '@buffcore/contracts/workbench';
import { readAgentsFile } from '../agents-file.ts';
import { snapshotsDir } from '../prototype/report.ts';
import { recoverSnapshots } from '../prototype/snapshot-storage.ts';
import { agentDiscovery } from './agent-discovery.ts';
import { appIconFact } from './app-icon.ts';
import { authorityStudio } from './approval-artifact.ts';
import type { ApprovalContext } from './approval-authority.ts';
import { primeRecordLocation } from './autopilot-records.ts';
import { findAgents } from './chat/find.ts';
import { scrubLaunchIds } from './chat/launch-ids.ts';
import { ChatStore } from './chat/store.ts';
import { ChatSummaries } from './chat/summaries.ts';
import { chatSummary, turnFact } from './chat/turn-fact.ts';
import { liveTurnFact } from './chat/turn-owner.ts';
import { onFactsChanged } from './merge-events.ts';
import { readPlan } from './plan-files.ts';
import { readPlatforms } from './platforms-read.ts';
import { releaseFacts } from './release-fact.ts';
import type { UiServerOptions } from './server.ts';
import { visibleRuns } from './snapshot-view.ts';
import { FactsCache, FactsCaches, Shared } from './studio-facts.ts';
import { studioT } from './studio-messages.ts';
import {
  type Request,
  type Slow,
  slowReaders,
  steadyFacts,
  unknownWhenStale,
} from './studio-slow.ts';
import { studioVersions } from './studio-versions.ts';
import { workFacts } from './worktrees.ts';

export const studioHelp = () => studioT('ui.studio');

async function branchAt(root: string): Promise<string> {
  try {
    const { stdout } = await promisify(execFile)('git', ['branch', '--show-current'], {
      cwd: root,
      timeout: 10_000,
    });
    return stdout.trim();
  } catch {
    return '';
  }
}

/** The Prototype page's selection, with ambiguous or missing plan entries held for a person. */
export async function prototypeChange(
  root: string,
  context?: ApprovalContext,
): Promise<string | undefined> {
  // Keep selection in sync with openPrototype in packages/admin-shell/src/workbench/app/prototype.ts.
  const [plan, branch, work] = await Promise.all([
    readPlan(root, Boolean(context)),
    branchAt(root),
    workFacts(root, Boolean(context)),
  ]);
  const facts: Pick<StudioState, 'plan' | 'work' | 'versions'> = context
    ? await authorityStudio(root, { plan, work }, context)
    : { plan, work };
  const changes = facts.plan?.changes ?? [];
  const onBranch = changes.filter((change) => !!branch && change.branch === branch);
  if (onBranch.length > 1) return undefined;
  const change =
    onBranch[0]?.id ??
    facts.work?.autopilot?.findLast((choice) => choice.step === 'prototype')?.change ??
    changes.find((change) => change.state !== 'merged')?.id ??
    (context ? facts.versions?.[0]?.change : studioVersions(root)[0]?.change);
  const matches = changes.filter((entry) => entry.id === change);
  return matches.length === 1 && matches[0]?.state !== 'merged' ? change : undefined;
}

/**
 * Read files and the branch on each poll. With `cached` (the running studio), the facts that run
 * Git come from a cache that one refresh fills off the request path, marked stale when old.
 */
export function studioState(
  root: string,
  options: Pick<UiServerOptions, 'product' | 'stack' | 'runner' | 'plan'>,
  detect: () => Promise<FoundAgent[]> = findAgents,
  held: (id: string) => boolean = () => false,
  cached = false,
) {
  let found: Promise<FoundAgent[]> | undefined;
  const caches = new FactsCaches<Slow>();
  const summaries = new ChatSummaries(root, new ChatStore(root));
  // Viewers' refreshes join one read of what does not depend on the viewer.
  const shared = cached ? new Shared() : undefined;
  if (cached) void primeRecordLocation(root);
  // A level or planning save here drops the held value in every viewer's cache and the shared read.
  if (cached)
    onFactsChanged((facts) => {
      if (facts.includes('levels')) shared?.drop('levels:');
      caches.expire(...facts);
    });
  const slowFacts = async (request: Request | undefined) => {
    const readers = slowReaders(root, request, summaries, branchAt, shared);
    if (!cached) {
      const [work, release, levels, unsaved] = await Promise.all([
        readers.work(),
        readers.release(),
        // A level that could not be read is unknown (left out), as in the cache.
        readers.levels().catch(() => undefined),
        readers.unsaved(),
      ]);
      return { facts: { work, release, levels, unsaved } as Partial<Slow>, stale: [] };
    }
    void primeRecordLocation(root);
    const viewer = request?.hosted ? request.identity?.viewer : undefined;
    const key = JSON.stringify([
      Boolean(request?.approval),
      Boolean(request?.level),
      viewer ?? null,
    ]);
    return caches
      .for(
        key,
        () =>
          new FactsCache<Slow>(
            readers,
            {
              work: (value) => value.work !== undefined,
            },
            undefined,
            steadyFacts,
          ),
      )
      .read();
  };
  return async (request?: Request) => {
    recoverSnapshots(snapshotsDir(root));
    if (detect !== findAgents) found ??= detect();
    const discovery = detect === findAgents ? agentDiscovery(root) : found;
    const [file, agents, slow] = await Promise.all([
      readAgentsFile(root),
      discovery,
      slowFacts(request),
    ]);
    const branch = slow.facts.branch ?? (cached ? '' : await branchAt(root));
    // A stale fact is shown as unknown, never as the healthy answer it last gave.
    const {
      work: tree,
      release: proof,
      levels,
      unsaved,
    } = unknownWhenStale(slow.facts, slow.stale);
    const work = tree?.work;
    const stack = options.stack.info();
    const store = new ChatStore(root);
    const runs = options.runner.all();
    const { run: postMerge, release } = proof
      ? releaseFacts(root, runs, proof)
      : { run: undefined, release: undefined };
    const combinedRuns = { ...runs, ...(postMerge ? { 'post-merge': postMerge } : {}) };
    const state = {
      product: { name: options.product, branch },
      appUrl: stack.answers?.app ? stack.app : undefined,
      agents: { file, found: agents },
      stack,
      runs: visibleRuns(combinedRuns),
      seeds: options.plan().seeds,
      versions: studioVersions(
        root,
        Boolean(request?.approval),
        tree?.plan.changes.map((entry) => entry.id),
      ),
      platforms: readPlatforms(root),
      appIcon: appIconFact(root),
      ...(tree ? { plan: { ...tree.plan, ...(unsaved ? { unsaved } : {}) } } : {}),
      ...(cached
        ? slow.facts.chats && {
            chats: slow.facts.chats.map(({ id, summary, stored, live }) => {
              const turn = held(id) ? stored : live;
              return turn ? { ...summary, turn } : summary;
            }),
          }
        : {
            chats: await Promise.all(
              store
                .all()
                .map(async (chat) =>
                  chatSummary(
                    chat,
                    held(chat.id) ? turnFact(chat) : await liveTurnFact(store, root, chat),
                  ),
                ),
            ),
          }),
      work,
      ...(release ? { release } : {}),
      ...(levels
        ? {
            committedLevel: levels.committed,
            effectiveLevel: levels.effective,
            ...(levels.neverAsk ? { neverAsk: true } : {}),
            ...(levels.commit ? { levelCommit: levels.commit } : {}),
          }
        : {}),
      ...(slow.stale.length ? { stale: slow.stale } : {}),
    };
    return studioStateSchema.parse(JSON.parse(scrubLaunchIds(JSON.stringify(state))));
  };
}
