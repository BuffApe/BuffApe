import { readRecord } from './autopilot-records.ts';
import { mainHas } from './merge-observed.ts';
import { closeRecord, withdraw } from './merge-record.ts';

/**
 * Under the publication lock the caller holds: withdraw each waiting Autopilot claim (of the named
 * changes, or all) whose head main does not hold, so a host's later settle of it is unknown. A
 * head main already holds is a merge, left for the next read to record. A Git that cannot say
 * withdraws: Autopilot never keeps a claim it cannot judge.
 */
export async function withdrawWaiting(root: string, changes?: readonly string[]): Promise<number> {
  let count = 0;
  for (const pending of readRecord(root)?.pending ?? []) {
    if (!pending.automatic || (changes && !changes.includes(pending.change))) continue;
    if (await mainHas(root, pending.head).catch(() => false)) continue;
    if (await closeRecord(root, withdraw(pending, undefined))) count++;
  }
  return count;
}
