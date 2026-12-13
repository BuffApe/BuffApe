import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createI18n, matchLocale } from '@buffcore/i18n';
import { type LatestRelease, readState, skipHolds, updateQuietly } from '../community-state.ts';
import { sharing, track } from '../usage.ts';
import { HIGHLIGHTS_FROM, KINDS, type ReleaseHighlights } from './highlights.ts';
import { en } from './update.en.ts';
import { es } from './update.es.ts';
import { type CheckOptions, latestRelease } from './update-check.ts';
import { compareVersions, featuresOf, pinOf } from './upgrade-files.ts';
import { installedCli } from './upgrade-notes.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
export const locale = () =>
  matchLocale(
    (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
      .replace('_', '-')
      .split('.')[0],
    messages.locales,
  );
export const updateT = (key: keyof typeof en, values?: Record<string, string | number>) =>
  messages.t(locale(), key, values);

/** What a product is behind by: its pin, the newest release and what came in between. */
export interface UpdateSummary {
  name: string;
  current: string;
  latest: string;
  /** Every release since the product's, newest first, from the manifest's `highlights`. */
  releases: ReleaseHighlights[];
  /** False when the manifest had no `highlights`: the link says what's in it. */
  hasHighlights: boolean;
  /** True when releases since the product's are missing from the list (older than its ten). */
  olderUnlisted: boolean;
  /** The releases whose upgrade notes are for this product's features, oldest first. */
  steps: string[];
  /** The changelog at the newest release, from the package's `repository` field. */
  changelog: string | null;
}

function ownManifest(root: string): Record<string, unknown> {
  const cli = installedCli(root);
  const file = cli
    ? join(cli, 'package.json')
    : resolve(import.meta.dirname, '..', '..', 'package.json');
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

/** The public name in notices, from the package's `displayName`, never a name in the code. */
export function productName(root: string): string {
  const name = ownManifest(root).displayName;
  return typeof name === 'string' ? name : '@buffcore/cli';
}

/** `https://github.com/o/r/blob/v1.2.3/CHANGELOG.md` from a `git+https://github.com/o/r.git`. */
export function changelogLink(repository: string | null, version: string): string | null {
  const base = repository?.match(/github\.com[/:]([^/]+\/[^/.]+?)(?:\.git)?$/)?.[1];
  return base ? `https://github.com/${base}/blob/v${version}/CHANGELOG.md` : null;
}

/** The summary for the product at `root` against `latest`; null when it is not behind. */
export function summarize(root: string, latest: LatestRelease): UpdateSummary | null {
  const configFile = join(root, 'buffcore.config.ts');
  if (!existsSync(configFile)) return null;
  const config = readFileSync(configFile, 'utf8');
  const current = pinOf(config);
  if (compareVersions(latest.version, current) <= 0) return null;
  const releases = (latest.highlights ?? [])
    .filter((r) => compareVersions(r.version, current) > 0)
    .filter((r) => compareVersions(r.version, latest.version) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version));
  const on = featuresOf(config);
  const steps = releases
    .filter(({ notesFor }) => notesFor.some((f) => f === 'every' || on === null || on.includes(f)))
    .map((r) => r.version)
    .reverse();
  const listed = latest.highlights ?? [];
  const oldest = listed.map((r) => r.version).sort(compareVersions)[0];
  // The list holds the last ten releases, and none from before the Highlights block.
  const olderUnlisted =
    !!oldest &&
    compareVersions(current, oldest) < 0 &&
    (listed.length >= 10 || compareVersions(current, HIGHLIGHTS_FROM) < 0);
  return {
    name: productName(root),
    current,
    latest: latest.version,
    releases,
    hasHighlights: latest.highlights !== null,
    olderUnlisted,
    steps,
    changelog: changelogLink(latest.repository ?? null, latest.version),
  };
}

/** The one line: counts by kind, or the version and its link when there are no highlights. */
export function noticeLine(summary: UpdateSummary): string {
  const { name, latest, current } = summary;
  if (!summary.hasHighlights || summary.releases.length === 0)
    return updateT('update.lineNoHighlights', {
      name,
      latest,
      current,
      link: summary.changelog ?? '',
    });
  const lines = summary.releases.flatMap((r) => r.lines);
  const counts = KINDS.map((kind) => ({ kind, count: lines.filter((l) => l.kind === kind).length }))
    .filter(({ count }) => count > 0)
    .map(({ kind, count }) => updateT(`update.${kind}`, { count }));
  const list = new Intl.ListFormat(locale(), { type: 'unit', style: 'short' }).format(counts);
  return updateT('update.line', { name, latest, current, counts: list });
}

/** The line for the product at `root`, whenever it is behind (`ape mcp`'s answers carry it). */
export async function updateNotice(root: string, options: CheckOptions = {}) {
  const latest = await latestRelease(root, options);
  if (!latest || skipHolds(readState(options.home), latest.version, options.now)) return null;
  const summary = summarize(root, latest);
  return summary ? noticeLine(summary) : null;
}

const today = (now: Date) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/** A JSON answer with the line as its `updateNotice` field, when there is one (`ape mcp`). */
export const withUpdateNotice = <T extends object>(answer: T, notice: string | null) =>
  notice ? { ...answer, updateNotice: notice } : answer;

/** The line when it hasn't shown today for this product; `markShown` records that it did. */
export async function dueNotice(root: string, options: CheckOptions = {}) {
  const day = today(options.now ?? new Date());
  if (readState(options.home).noticeShown[resolve(root)] === day) return null;
  return updateNotice(root, options);
}

export function markShown(root: string, options: CheckOptions = {}) {
  const day = today(options.now ?? new Date());
  updateQuietly((state) => {
    state.noticeShown[resolve(root)] = day;
  }, options.home);
  try {
    noticeShown(root, options.home);
  } catch {
    // Usage never stops the notice.
  }
}

/** `update_notice { action: shown }`: the product's pin and the newest release. */
function noticeShown(root: string, home?: string) {
  if (!sharing({ home })) return;
  const to = readState(home).lastCheck?.latest?.version;
  const config = join(root, 'buffcore.config.ts');
  if (to && existsSync(config))
    track(
      'update_notice',
      { action: 'shown', from: pinOf(readFileSync(config, 'utf8')), to },
      {
        home,
      },
    );
}

/** The line at most once a day per product (`ape dev`): the day it showed is kept per folder. */
export async function noticeOnceADay(root: string, options: CheckOptions = {}) {
  const line = await dueNotice(root, options);
  if (line) markShown(root, options);
  return line;
}
