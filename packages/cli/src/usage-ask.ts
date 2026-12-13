import { repositoryUrl } from './community-home.ts';
import { readState, updateState } from './community-state.ts';
import { offSwitches, type UsageOptions } from './usage.ts';
import { BUFFCORE_RELEASE } from './version.ts';

/**
 * When the usage question is asked (C8), in the studio or at the end of `ape create`: only before
 * any answer (studio, terminal or agent), never while an off switch is set. "Not now" in the studio
 * puts it off: it returns once, a week later, then never.
 */

const WEEK = 7 * 24 * 60 * 60 * 1000;

export function usageAskDue({ env = process.env, home, now }: UsageOptions = {}): boolean {
  if (offSwitches(env).length) return false;
  const { usage, usageLater } = readState(home);
  if (usage !== null) return false;
  const [first, second] = usageLater;
  if (!first) return true;
  if (second) return false;
  return (now?.() ?? new Date()).getTime() - Date.parse(first) >= WEEK;
}

/** "Not now": the time is kept; the second one ends the asking. */
export function putOffUsage({ home, now }: UsageOptions = {}): void {
  const at = (now?.() ?? new Date()).toISOString();
  updateState((state) => {
    state.usageLater = [...state.usageLater, at].slice(0, 2);
  }, home);
}

/** The public list of events at this release's tag, from the package's `repository` field. */
export function eventsListUrl(): string | null {
  const repository = repositoryUrl();
  return repository ? `${repository}/blob/v${BUFFCORE_RELEASE}/docs/EVENTS_LIST.md` : null;
}
