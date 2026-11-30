import type { RouteDef } from '@buffcore/contracts';

export const MIN_AI_DESCRIPTION_LENGTH = 40;

export interface AiDoorProblem {
  key: string;
  problem: 'no_description' | 'thin_description' | 'no_door' | 'both';
}

/**
 * The routes without an AI door: no description (or under 40 characters, or only its method and
 * path), neither `mcp` nor `closedBecause`, or both.
 */
export function aiDoorProblems(
  routes: Iterable<{ key: string; route: RouteDef }>,
): AiDoorProblem[] {
  const problems: AiDoorProblem[] = [];
  for (const { key, route } of routes) {
    const description = route.description?.trim();
    if (!description) problems.push({ key, problem: 'no_description' });
    else if (
      description.length < MIN_AI_DESCRIPTION_LENGTH ||
      description.replace(/\s+/g, ' ').toLowerCase() ===
        `${route.method} ${route.path}`.toLowerCase()
    ) {
      problems.push({ key, problem: 'thin_description' });
    }
    const offered = route.mcp === true;
    const closed = Boolean(route.closedBecause?.trim());
    if (!offered && !closed) problems.push({ key, problem: 'no_door' });
    if (offered && closed) problems.push({ key, problem: 'both' });
  }
  return problems;
}
