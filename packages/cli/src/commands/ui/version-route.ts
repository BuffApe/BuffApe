// The studio's version notice (C3): what this product is behind by, from the version check's cache,
// and the person's choices (skip, seen, the switch). The browser talks only to this server; the
// server refreshes the cache at most once a day (C2's `latestRelease`), never while a page waits.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  type VersionAnswer,
  type VersionNews,
  type VersionNow,
  versionBodySchema,
} from '@buffcore/contracts/workbench';
import { type CommunityState, readState, skipHolds, updateState } from '../../community-state.ts';
import { latestRelease } from '../update-check.ts';
import { productName, summarize } from '../update-notice.ts';
import { compareVersions, featuresOf, pinOf } from '../upgrade-files.ts';
import type { UiRoute } from './routes.ts';

export interface VersionOptions {
  env?: NodeJS.ProcessEnv;
  /** The config folder (`configHome()` when absent). */
  home?: string;
  now?: () => Date;
}

const WEEK = 7 * 24 * 60 * 60 * 1000;
let refreshing: Promise<unknown> | undefined;

function configOf(root: string): { current: string; on: string[] | null } | null {
  try {
    const config = readFileSync(join(root, 'buffcore.config.ts'), 'utf8');
    return { current: pinOf(config), on: featuresOf(config) };
  } catch {
    return null;
  }
}

async function newsOf(
  root: string,
  state: CommunityState,
  options: VersionOptions,
): Promise<VersionNews | null> {
  const { env, home } = options;
  const now = options.now?.() ?? new Date();
  const latest = await latestRelease(root, { env, home, now, cacheOnly: true });
  // A refresh in the background, at most one at a time; `latestRelease` asks once a day.
  if (!refreshing)
    refreshing = latestRelease(root, { env, home, now })
      .catch(() => null)
      .finally(() => {
        refreshing = undefined;
      });
  const config = configOf(root);
  const summary = latest && config ? summarize(root, latest) : null;
  if (!latest || !config || !summary) return null;
  const stepped = summary.releases.filter((release) => summary.steps.includes(release.version));
  const stepsFor = [
    ...new Set(
      stepped
        .flatMap((release) => release.notesFor)
        .filter((key) => key === 'every' || config.on === null || config.on.includes(key)),
    ),
  ];
  const lines = summary.releases.flatMap((release) => release.lines);
  return {
    product: summary.name,
    current: summary.current,
    latest: summary.latest,
    behind: summary.releases.length,
    security: lines.some((line) => line.kind === 'security'),
    lines,
    stepsFor,
    skipped: skipHolds(state, summary.latest, now),
    changelogUrl: summary.changelog,
  };
}

/** After an upgrade: what is new since the release the studio last ran this product on. */
function nowOf(root: string, state: CommunityState): VersionNow | null {
  const current = configOf(root)?.current;
  const before = state.running[resolve(root)];
  if (!current || !before || compareVersions(current, before) <= 0) return null;
  const lines = (state.lastCheck?.latest?.highlights ?? [])
    .filter(
      (r) => compareVersions(r.version, before) > 0 && compareVersions(r.version, current) <= 0,
    )
    .sort((a, b) => compareVersions(b.version, a.version))
    .flatMap((release) => release.lines);
  return lines.length ? { product: productName(root), current, lines } : null;
}

/** Keeps the release the studio runs this product on; "Now in your studio" compares with it. */
function markRunning(root: string, home?: string) {
  const current = configOf(root)?.current;
  if (!current) return;
  updateState((state) => {
    state.running[resolve(root)] = current;
  }, home);
}

export async function versionAnswer(
  root: string,
  options: VersionOptions = {},
): Promise<VersionAnswer> {
  const env = options.env ?? process.env;
  let state = readState(options.home);
  const now = nowOf(root, state);
  // First run, or nothing new to show since: this release is the one the studio now runs.
  const current = configOf(root)?.current;
  if (!now && current && state.running[resolve(root)] !== current) {
    try {
      markRunning(root, options.home);
      state = readState(options.home);
    } catch {
      // A read-only config folder: the next read tries again.
    }
  }
  return {
    news: await newsOf(root, state, { ...options, env }),
    now,
    check: env.APE_UPDATE_CHECK === '0' ? 'locked' : state.versionCheck ? 'on' : 'off',
  };
}

export function versionRoutes(root: string, options: VersionOptions = {}): UiRoute[] {
  return [
    {
      method: 'GET',
      path: '/api/version',
      handle: async () => ({ status: 200, body: await versionAnswer(root, options) }),
    },
    {
      method: 'POST',
      path: '/api/version',
      right: 'settings',
      origin: true,
      own: true,
      handle: async (request) => {
        const parsed = versionBodySchema.safeParse(await request.body().catch(() => null));
        if (!parsed.success) return { status: 400, body: { error: 'version.invalid' } };
        const body = parsed.data;
        const answer = await versionAnswer(root, options);
        const at = options.now?.() ?? new Date();
        if (body.action === 'skip') {
          if (answer.news?.latest !== body.version) return { status: 409, body: answer };
          const security = answer.news.security;
          updateState((state) => {
            state.skipped = body.version;
            state.skippedUntil = security ? new Date(at.getTime() + WEEK).toISOString() : null;
          }, options.home);
        } else if (body.action === 'seen') {
          markRunning(root, options.home);
        } else {
          if (answer.check === 'locked') return { status: 409, body: answer };
          updateState((state) => {
            state.versionCheck = body.on;
          }, options.home);
        }
        return { status: 200, body: await versionAnswer(root, options) };
      },
    },
  ];
}
