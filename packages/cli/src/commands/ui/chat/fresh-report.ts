// The snapshot a Prototype turn's own `ape prototype snapshot` wrote: the newest report under
// prototype/snapshots/, read only. A full one (no scene filter) with no problems passed.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Chat } from '@buffcore/contracts/workbench';

interface Report {
  commit: string;
  createdAt: string;
  scene?: unknown;
  problems: unknown[];
}

const isReport = (value: unknown): value is Report => {
  const report = value as Partial<Report> | null;
  return (
    typeof report?.commit === 'string' &&
    /^[a-f0-9]{7,64}$/.test(report.commit) &&
    typeof report.createdAt === 'string' &&
    Array.isArray(report.problems)
  );
};

/** A Prototype step's own chat: its turns draw the scenes and take the snapshots. */
export const prototypeTurn = (chat: Chat) =>
  chat.page === 'prototype' && chat.title === 'prototype' && chat.work === 'design';

/**
 * The newest report's folder (`prototype/snapshots/<commit>`) when it is full, passed and was
 * written at or after `since` (the turn's start): a report the turn never took does not count.
 */
export async function passingFullReport(root: string, since: number): Promise<string | undefined> {
  const dir = join(root, 'prototype', 'snapshots');
  const folders = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const reports = await Promise.all(
    folders
      .filter((folder) => folder.isDirectory() && !folder.isSymbolicLink())
      .map((folder) =>
        readFile(join(dir, folder.name, 'report.json'), 'utf8').then(
          (text) => {
            const report: unknown = JSON.parse(text);
            return isReport(report) && report.commit === folder.name ? report : undefined;
          },
          () => undefined,
        ),
      ),
  );
  const newest = reports
    .filter((report) => report !== undefined)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!newest || newest.scene !== undefined || newest.problems.length) return;
  const created = Date.parse(newest.createdAt);
  if (!(created >= since)) return;
  return `prototype/snapshots/${newest.commit}`;
}
