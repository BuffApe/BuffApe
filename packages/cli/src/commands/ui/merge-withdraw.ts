import { effectiveLevel } from '../agents-file.ts';
import { readRecord } from './autopilot-records.ts';
import { withdrawWaiting } from './merge-claims.ts';
import { mergeHoldPath, mergePublication } from './merge-hold.ts';

/** A person held, stopped or left Autopilot: its waiting claims end, under the publication lock. */
export async function withdrawAutopilotClaims(
  root: string,
  changes?: readonly string[],
): Promise<number> {
  // The record first: it needs no git, and most saves have no Autopilot claim waiting.
  if (!readRecord(root)?.pending.some((entry) => entry.automatic)) return 0;
  const path = mergeHoldPath(root);
  if (!path) return 0;
  return mergePublication(path, () => withdrawWaiting(root, changes));
}

/** After a level write: a level other than Autopilot withdraws Autopilot's waiting claims. */
export async function afterLevel(root: string): Promise<void> {
  if (effectiveLevel(root) !== 'auto') await withdrawAutopilotClaims(root).catch(() => 0);
}

/**
 * A person ends a wait the host never answered: only an Autopilot claim (a person's own wait is
 * unchanged), and never a head main already holds. The change can then be merged again.
 */
export async function withdrawMerge(root: string, change: string): Promise<boolean> {
  const path = mergeHoldPath(root);
  if (!path) return false;
  return mergePublication(path, async () => (await withdrawWaiting(root, [change])) > 0);
}
