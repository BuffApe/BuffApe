// How fast a snapshot draws: how many scene pages are open at once, and the PC's memory below
// which a run does not start (docs/PROTOTYPE.md).
import { freemem } from 'node:os';
import { t } from './messages.ts';
import { SnapshotRefused } from './snapshot-env.ts';

const GIB = 1024 ** 3;

/** The most pages `--pages` accepts. */
export const MAX_PAGES = 4;

/** Free memory for each extra page. A full run with two pages peaked at about 2 GB. */
export const EXTRA_PAGE_MEMORY = 2 * GIB;

/**
 * The PC's free memory below which a run does not start: servers and Chromium alone take about a
 * gigabyte and a half before the first page opens.
 */
export const MIN_FREE_MEMORY = 1.5 * GIB;

/** The seam tests replace; production asks the system. */
export const freeMemory = () => freemem();

/**
 * Half the cores (up to four) if memory can support them, otherwise two, or one under 2 GB.
 * Four admin pages have hit ERR_INSUFFICIENT_RESOURCES in past runs. Keep admin runs at two
 * by default after another four-page run lost a scene in the playground.
 */
export function pagesFor(
  cores: number,
  free: number,
  requested?: number,
  hasAdmin = false,
): number {
  if (requested !== undefined) return requested;
  const pages = Math.max(1, Math.min(hasAdmin ? 2 : MAX_PAGES, Math.floor(cores / 2)));
  if (free < EXTRA_PAGE_MEMORY) return 1;
  return free >= (pages - 1) * EXTRA_PAGE_MEMORY ? pages : 2;
}

/** `--pages`: a whole number from one to `MAX_PAGES`; anything else is refused (exit 2). */
export function pagesFlag(value: string): number {
  const pages = /^\d+$/.test(value) ? Number(value) : 0;
  if (pages < 1 || pages > MAX_PAGES)
    throw Object.assign(new Error(t('prototype.invalidPages', { max: MAX_PAGES })), {
      exitCode: 2,
    });
  return pages;
}

const MB = 1024 ** 2;

/**
 * The floor in bytes: `APE_SNAPSHOT_MIN_FREE_MB` (whole megabytes; 0 turns it off) or
 * `MIN_FREE_MEMORY`. Some systems (macOS) leave cached memory out of the free figure, so a healthy
 * computer can need the override. A value that is not a whole number is ignored.
 */
export function minFreeMemory(env: NodeJS.ProcessEnv = process.env): number {
  const set = env.APE_SNAPSHOT_MIN_FREE_MB;
  return set !== undefined && /^\d+$/.test(set) ? Number(set) * MB : MIN_FREE_MEMORY;
}

/** Refuses, before anything starts, when the PC's free memory is below the floor. */
export function requireMemory(free = freeMemory(), env: NodeJS.ProcessEnv = process.env): void {
  const need = minFreeMemory(env);
  if (free < need)
    throw new SnapshotRefused(
      t('prototype.lowMemory', {
        free: String(Math.floor(free / MB)),
        need: String(Math.ceil(need / MB)),
      }),
    );
}
