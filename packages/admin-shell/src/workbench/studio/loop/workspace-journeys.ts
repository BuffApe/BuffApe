// The workspace's journeys: the plan's (plan/journeys.md, by who does them and in which app) joined
// to the journeys the running app plays. A planned app journey the app lists (by key, or else by
// its title) is playable; the app's own journeys no plan line names follow, by the role it gives.
import type { PlayableJourney } from './prototype-bridge.ts';
import type { JourneyRole } from './types.ts';
import type { WorkspaceApp } from './workspace-state.tsx';

export interface WorkspaceJourney {
  /** The plan's id, or the app's key for a journey only the app lists. */
  id: string;
  name: string;
  where: WorkspaceApp;
  /** Each step's name from the plan; '' where the plan names none (the app's count is longer). */
  steps: readonly string[];
  /** The running app's key, when it plays this journey. */
  key?: string;
}
export interface WorkspaceGroup {
  /** None for the app's journeys that give no role. */
  role?: string;
  where: WorkspaceApp;
  journeys: readonly WorkspaceJourney[];
}

const named = (planned: readonly string[], count: number) =>
  Array.from({ length: count }, (_, i) => planned[i] ?? '');

type Row = JourneyRole['journeys'][number];

/**
 * Each planned app journey's match among the app's: by key first, across every plan row, then by
 * title among the app's journeys no row took. One app journey is never two rows.
 */
function matches(roles: readonly JourneyRole[], live: readonly PlayableJourney[]) {
  const rows = roles.flatMap((role) => (role.where === 'app' ? role.journeys : []));
  const found = new Map<Row, PlayableJourney>();
  const used = new Set<string>();
  const take = (row: Row, by: (entry: PlayableJourney) => boolean) => {
    const entry = found.has(row) ? undefined : live.find((e) => !used.has(e.key) && by(e));
    if (!entry) return;
    found.set(row, entry);
    used.add(entry.key);
  };
  for (const row of rows) take(row, (entry) => entry.key === row.id);
  for (const row of rows) take(row, (entry) => entry.title === row.name);
  return { found, used };
}

export function workspaceGroups(
  roles: readonly JourneyRole[],
  live: readonly PlayableJourney[],
): WorkspaceGroup[] {
  const { found, used } = matches(roles, live);
  const planned = roles.map(
    (role): WorkspaceGroup => ({
      role: role.role,
      where: role.where,
      journeys: role.journeys.map((journey) => {
        const match = found.get(journey);
        return {
          id: journey.id,
          name: journey.name,
          where: role.where,
          steps: named(journey.steps, match?.steps ?? journey.steps.length),
          ...(match ? { key: match.key } : {}),
        };
      }),
    }),
  );
  const unplanned = new Map<string | undefined, WorkspaceJourney[]>();
  for (const entry of live) {
    if (used.has(entry.key)) continue;
    const list = unplanned.get(entry.role || undefined) ?? [];
    list.push({
      id: entry.key,
      name: entry.title,
      where: 'app',
      steps: named([], entry.steps),
      key: entry.key,
    });
    unplanned.set(entry.role || undefined, list);
  }
  const rest = Array.from(
    unplanned,
    ([role, journeys]): WorkspaceGroup => ({ ...(role ? { role } : {}), where: 'app', journeys }),
  );
  // The customer app's groups first, then the console's, each in the plan's order.
  return [...planned, ...rest]
    .filter((group) => group.journeys.length > 0)
    .sort((a, b) => Number(a.where === 'console') - Number(b.where === 'console'));
}

/** The journey the shown app has open: the app's playing one or one looked at, or the console's. */
export function openJourney(
  groups: readonly WorkspaceGroup[],
  where: WorkspaceApp,
  id: string | undefined,
  key?: string,
): WorkspaceJourney | undefined {
  const all = groups.flatMap((group) => group.journeys).filter((j) => j.where === where);
  return (key ? all.find((j) => j.key === key) : undefined) ?? all.find((j) => j.id === id);
}
