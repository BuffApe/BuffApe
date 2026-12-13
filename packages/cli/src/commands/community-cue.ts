import { type CommunityState, readState, updateQuietly } from '../community-state.ts';
import { communityT } from './community.ts';

/**
 * The cue (C10): once an app has run, `ape dev`'s output and `ape mcp`'s `app_inventory` (as
 * `communityCue`) carry one line for the person, once per command run, until the three questions
 * (usage, letter, star) all have an answer. Never with a failure: the callers add it only to a
 * success.
 */
export const cueDue = (state: CommunityState): boolean =>
  (state.appRan !== null || state.firstWin !== null) &&
  (state.usage === null || state.letter === null || state.star === null);

/** The line when it is due, else null. */
export function communityCue(home?: string): string | null {
  return cueDue(readState(home)) ? communityT('community.cue') : null;
}

/** An app ran (`ape dev` is ready): record it the first time, then the line when due. */
export function appRanCue(home?: string, now = new Date()): string | null {
  updateQuietly((state) => {
    state.appRan ??= now.toISOString();
  }, home);
  return communityCue(home);
}

/** `app_inventory`'s answer with the line as `communityCue`, when the app starts and it is due. */
export const withCommunityCue = <T extends { problem: string | null }>(
  answer: T,
  cue: string | null,
) => (cue && answer.problem === null ? { ...answer, communityCue: cue } : answer);

/**
 * For one `ape mcp` run: each `app_inventory` answer goes through it, and the first one whose app
 * starts carries the line, when due; the rest never do.
 */
export function inventoryCue(home?: string) {
  let given = false;
  return <T extends { problem: string | null }>(answer: T) => {
    if (given || answer.problem !== null) return answer;
    const cue = communityCue(home);
    if (cue) given = true;
    return withCommunityCue(answer, cue);
  };
}
