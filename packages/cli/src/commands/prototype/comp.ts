// The comp (docs/PROTOTYPE.md): the three deciding screens, scenes under `comp/`, shot at the first
// surface's width into their own folder (`prototype/snapshots/comp/<commit>/`), never into the
// scenes' report. A person approves the look; `comp-record.ts` keeps that approval.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Frame } from '@buffcore/config';
import type { FirstSurface } from '@buffcore/contracts/workbench';
import { type SnapshotReport, snapshotsDir } from './report.ts';
import { sha256 } from './snapshot-hashes.ts';

export const COMP_PREFIX = 'comp/';
/**
 * `plan/structure.md`'s one header field, before its table; absent, desktop comes first. Any case,
 * spaces around the value allowed. `SURFACE_FIELD` finds a line meant as one, right or wrong.
 */
export const SURFACE_LINE = /^surface:[ \t]*(desktop|phone)[ \t]*$/i;
export const SURFACE_FIELD = /^surface[ \t]*:/i;
export const isCompScene = (key: string) => key.startsWith(COMP_PREFIX);
/** Where a snapshot folder's comp runs go: beside the commits, never inside one. */
export const compDir = (snapshots: string) => join(snapshots, 'comp');
/** The frame the comp is judged in: the product's desktop frame, or the phone's 390. */
export const compFrame = (surface: FirstSurface): Frame =>
  surface === 'phone' ? 'phone' : 'desktop';

/** Which surface comes first, as `plan/structure.md` says (the parser's rule); absent, desktop. */
export function firstSurface(root: string): FirstSurface {
  let text = '';
  try {
    text = readFileSync(join(root, 'plan', 'structure.md'), 'utf8');
  } catch {
    return 'desktop';
  }
  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    if (line.startsWith('|')) break;
    const found = SURFACE_LINE.exec(line);
    if (found) return found[1]?.toLowerCase() as FirstSurface;
  }
  return 'desktop';
}

export interface CompSnapshot {
  /** `prototype/snapshots/comp/<commit>`, from the product's root. */
  folder: string;
  report: SnapshotReport;
  /** What Approve the look signs: the comp report's bytes (they hold each picture's hash). */
  fingerprint: string;
}

/** The newest finished comp snapshot, by its report's date. */
export function newestComp(root: string): CompSnapshot | undefined {
  const dir = compDir(snapshotsDir(root));
  let best: (CompSnapshot & { at: number }) | undefined;
  let entries: string[] = [];
  try {
    entries = readdirSync(dir).filter((name) => /^[0-9a-f]{7,64}$/.test(name));
  } catch {
    return;
  }
  for (const name of entries) {
    let bytes: Buffer;
    let report: SnapshotReport;
    try {
      bytes = readFileSync(join(dir, name, 'report.json'));
      report = JSON.parse(String(bytes));
    } catch {
      continue;
    }
    const at = Date.parse(report?.createdAt ?? '');
    if (!Array.isArray(report?.scenes) || report.commit !== name || !Number.isFinite(at)) continue;
    if (best && best.at >= at) continue;
    const folder = `prototype/snapshots/comp/${name}`;
    best = { folder, report, fingerprint: `comp:${sha256(bytes)}`, at };
  }
  if (!best) return;
  const { at: _at, ...comp } = best;
  return comp;
}
