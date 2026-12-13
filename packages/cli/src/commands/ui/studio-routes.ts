import type { StudioState } from '@buffcore/contracts/workbench';
import { type Access, canRead, readableFields } from './access.ts';
import { agentCheckRoute } from './agent-check-route.ts';
import { agentsRoute } from './agents-route.ts';
import { appIconRoutes } from './app-icon-route.ts';
import { authorityStudio } from './approval-artifact.ts';
import { authorityFor } from './approval-authority.ts';
import { brandApprovalRoute } from './approve.ts';
import { recordKnown } from './autopilot-records.ts';
import { commentRoutes } from './comments.ts';
import { heartRoutes } from './heart-route.ts';
import type { UiIdentity } from './host.ts';
import { levelRoute } from './level-route.ts';
import { localViewer } from './local-viewer.ts';
import { mergeRoutes } from './merge-route.ts';
import { mergeStudio } from './merge-state.ts';
import { outsideState } from './outside.ts';
import { outsideMergeRoute } from './outside-merge.ts';
import { outsideRoute } from './outside-route.ts';
import { prototypeCompRoutes } from './prototype-comp-route.ts';
import { planPrototypeOnMain } from './prototype-main.ts';
import { prototypeScenesRoute } from './prototype-scenes-route.ts';
import { reopenRoute } from './reopen-route.ts';
import { reportRoutes } from './report-route.ts';
import type { UiRequest, UiRoute } from './routes.ts';
import { saveRoute } from './save-route.ts';
import { startSourcesRoutes } from './start-sources-route.ts';
import { structureSurfaceRoute } from './structure-surface.ts';
import { Latest } from './studio-facts.ts';
import { usageRoutes } from './usage-route.ts';
import { versionRoutes } from './version-route.ts';

type StudioBody = StudioState & Pick<UiIdentity, 'viewer' | 'machine'> & { contained: boolean };
export const studioAccess = {
  viewer: true,
  machine: true,
  contained: true,
  hostLaunched: true,
  product: true,
  appUrl: true,
  plan: true,
  versions: true,
  chats: 'read:chats',
  agents: 'read:agents',
  runs: 'read:runs',
  stack: 'read:runs',
  work: 'read:runs',
  outside: true,
  seeds: 'read:runs',
  release: 'read:runs',
  platforms: 'read:runs',
  appIcon: 'read:runs',
  committedLevel: 'read:agents',
  effectiveLevel: 'read:agents',
  neverAsk: 'read:agents',
  level: true,
  levelCommit: 'read:agents',
  stale: 'read:runs',
} satisfies Record<keyof StudioBody, Access>;

function readablePlan(plan: StudioState['plan'], viewer?: UiIdentity['viewer']) {
  if (!plan || canRead(viewer, 'read:runs')) return plan;
  return {
    ...plan,
    changes: plan.changes.map(({ places: _places, ...change }) => change),
  };
}

/** The server signs in the viewer and checks rights before these routes. */
export function studioRoutes(
  root: string,
  state: (
    request?: Pick<UiRequest, 'hosted' | 'identity' | 'approval' | 'level'>,
  ) => Promise<StudioState>,
  /** The running studio: Git-backed answers come from the last run, never from the request. */
  cached = false,
): UiRoute[] {
  const later = cached ? new Latest() : undefined;
  const merged = async (current: StudioState, request: UiRequest): Promise<StudioState> => {
    if (!later) return mergeStudio(root, current, request);
    const key = JSON.stringify([
      'merge',
      current.work,
      request.identity?.viewer.rights,
      Boolean(request.merge),
      request.mergeTimeoutMs,
    ]);
    // What a read has not answered yet is unknown, as mergeStudio shows an unreadable record: never
    // the quiet work that would let a change waiting on the host look free to merge.
    const unknown = { ...current, work: undefined };
    if (!recordKnown(root)) return unknown;
    const { work } = await later.get(
      key,
      () => mergeStudio(root, current, request).catch(() => unknown),
      unknown,
    );
    return { ...current, work };
  };
  const onMain = (plan: StudioState['plan'], versions: StudioState['versions']) =>
    later
      ? later.get(
          JSON.stringify(['main', plan, versions]),
          () => planPrototypeOnMain(root, plan, versions),
          plan,
        )
      : planPrototypeOnMain(root, plan, versions);
  return [
    ...commentRoutes(root),
    ...mergeRoutes(root),
    saveRoute(root),
    brandApprovalRoute(root),
    reopenRoute(root),
    agentsRoute(root),
    agentCheckRoute(root),
    prototypeScenesRoute(root),
    ...prototypeCompRoutes(root),
    structureSurfaceRoute(root),
    outsideRoute,
    outsideMergeRoute(root),
    {
      method: 'GET',
      path: '/api/studio',
      readable: true,
      handle: async (request) => {
        const { identity, hosted, approval, level, contained = false, hostLaunched } = request;
        // Read beside the facts, never after them: its own wait is bounded and starts no later.
        const shown = hosted ? identity?.viewer : localViewer(root, identity?.viewer);
        const current = await merged(await state({ identity, hosted, approval, level }), request);
        const context = authorityFor({ identity, approval });
        const checked = context
          ? { ...current, ...(await authorityStudio(root, current, context)) }
          : current;
        return {
          status: 200,
          body: readableFields(
            {
              ...checked,
              plan: readablePlan(await onMain(checked.plan, checked.versions), identity?.viewer),
              // Shown only: rights below are still the signed-in or local identity's own.
              viewer: await shown,
              machine: identity?.machine,
              contained,
              hostLaunched: hostLaunched === true,
              level,
              outside: outsideState(request.outside),
            },
            identity?.viewer,
            studioAccess,
          ),
        };
      },
    },
    levelRoute(root),
    ...versionRoutes(root),
    ...startSourcesRoutes(root),
    ...appIconRoutes(root),
    ...heartRoutes(root),
    ...usageRoutes({ root }),
    ...reportRoutes(root),
  ];
}
