// Learning without a person (S3c): a full run that finds a problem in a look the last selector run
// didn't draw for that scene records the miss in `prototype/snapshots/selector-misses.json`
// (committed with the report), and later selector turns get the latest misses as examples.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SnapshotReport } from './report.ts';

export const MISSES_FILE = 'selector-misses.json';
/** The misses kept, newest last. */
export const MAX_MISSES = 20;

export interface SelectorMiss {
  /** The full report that found it. */
  report: string;
  scene: string;
  check: string;
  theme: string;
  mode?: string;
  locale?: string;
}

const isMiss = (value: unknown): value is SelectorMiss => {
  const miss = value as Partial<SelectorMiss> | null;
  return (
    !!miss &&
    typeof miss.report === 'string' &&
    typeof miss.scene === 'string' &&
    typeof miss.check === 'string' &&
    typeof miss.theme === 'string'
  );
};

/** The latest misses in the snapshots folder; none when the file is missing or unreadable. */
export function readMisses(dir: string): SelectorMiss[] {
  try {
    const value: unknown = JSON.parse(readFileSync(join(dir, MISSES_FILE), 'utf8'));
    const misses = (value as { misses?: unknown } | null)?.misses;
    return Array.isArray(misses) ? misses.filter(isMiss).slice(-MAX_MISSES) : [];
  } catch {
    return [];
  }
}

/** Whether the selector run drew this problem's look for its scene: a floor look or a pick. */
function drawn(selector: NonNullable<SnapshotReport['selector']>, problem: SelectorMiss): boolean {
  const looks = [
    ...selector.floor,
    ...selector.picks.flatMap((pick) =>
      pick.scene === problem.scene && pick.look ? [pick.look] : [],
    ),
  ];
  return looks.some((look) => {
    const [theme, mode, locale] = look.split('.');
    return (
      theme === problem.theme &&
      (problem.mode === undefined || mode === problem.mode) &&
      (problem.locale === undefined || locale === problem.locale)
    );
  });
}

/** The problems of a full report that the last selector run (`last`) did not draw. */
export function findMisses(full: SnapshotReport, last: SnapshotReport | undefined): SelectorMiss[] {
  const selector = last?.selector;
  if (full.matrix !== 'full' || full.scene !== undefined || !selector) return [];
  return full.problems.flatMap((problem) => {
    if (!problem.scene) return [];
    const miss: SelectorMiss = {
      report: full.commit,
      scene: problem.scene,
      check: problem.check,
      theme: problem.theme,
      ...(problem.mode ? { mode: problem.mode } : {}),
      ...(problem.locale ? { locale: problem.locale } : {}),
    };
    return drawn(selector, miss) ? [] : [miss];
  });
}

/** Add the new misses, once each, and keep the latest; true when the file changed. */
export function recordMisses(dir: string, found: readonly SelectorMiss[]): boolean {
  if (!found.length) return false;
  const known = readMisses(dir);
  const keys = new Set(known.map((miss) => JSON.stringify({ ...miss, report: '' })));
  const added = found.filter((miss) => {
    const key = JSON.stringify({ ...miss, report: '' });
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });
  if (!added.length) return false;
  const misses = [...known, ...added].slice(-MAX_MISSES);
  writeFileSync(join(dir, MISSES_FILE), `${JSON.stringify({ misses }, null, 2)}\n`);
  return true;
}
