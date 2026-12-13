import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type ReleaseHighlights, validHighlights } from './commands/highlights.ts';
import { configHome } from './commands/port-claims.ts';

/**
 * The local state of the community loop (contract 8): one file per person, `community.json` in
 * `ape`'s config folder, shared by every product on this computer and by the studio's server.
 * A missing or unreadable file reads as the defaults; every write replaces the file whole.
 */

/** What the registry's `latest` tag of `@buffcore/cli` said, as the version check keeps it. */
export interface LatestRelease {
  version: string;
  /** The manifest's `highlights` (contract 6); null when the registry dropped the field. */
  highlights: ReleaseHighlights[] | null;
  /** The manifest's `repository` URL, for the changelog link when highlights are missing. */
  repository: string | null;
}

export interface CommunityState {
  /** Made the first time something asks for it (`installId`); not shared until usage is on. */
  install: { id: string; since: string } | null;
  /** When the person last reset or forgot the ID: a copy dated before it never wins again (C7). */
  resetAt: string | null;
  /**
   * The install being forgotten (C7): written before the home is asked, cleared once it answers.
   * While it is set nothing is recorded or sent under any ID; `ape usage forget` asks again for it.
   */
  forgetting: { id: string; since: string } | null;
  /** The install ID whose events the home first took (C7); null until then, and after a reset. */
  sharedFrom: string | null;
  /** The person's answer to usage sharing: null until asked (C7). */
  usage: 'on' | 'off' | null;
  /** When the person said "Not now" to the studio's ask (C8): once, it returns a week later; twice, never. */
  usageLater: string[];
  /** The letter: `sent` once the sign-up went out, `declined` for no (C4). */
  letter: 'sent' | 'declined' | null;
  /** The star: `done` (starred, or already had), `declined` for no (C4). */
  star: 'done' | 'declined' | null;
  /** When the person's app first opened in the studio's preview: the heart's dot shows from then (C4). */
  firstWin: string | null;
  /** When an app first ran here (`ape dev` ready): the agent's cue shows from then (C10). */
  appRan: string | null;
  /** The heart's panel was opened once: its dot never shows again (C4). */
  heartOpened: boolean;
  /** The version check's switch (the studio's Settings, C3); `APE_UPDATE_CHECK=0` also turns it off. */
  versionCheck: boolean;
  /** The last check: when, which registry, and what it said (null when it couldn't be reached). */
  lastCheck: { at: string; registry: string; latest: LatestRelease | null } | null;
  /** The release the person chose to skip (C3); no notice until a newer one. */
  skipped: string | null;
  /** A security release can only be put off: the skip holds until this time, then it returns (C3). */
  skippedUntil: string | null;
  /** Product folder → the release the studio last ran it on, for "Now in your studio" (C3). */
  running: Record<string, string>;
  /** Product folder → the local date (YYYY-MM-DD) its one-line notice last showed. */
  noticeShown: Record<string, string>;
}

const FILE = 'community.json';

export const defaultState = (): CommunityState => ({
  install: null,
  resetAt: null,
  forgetting: null,
  sharedFrom: null,
  usage: null,
  usageLater: [],
  letter: null,
  star: null,
  firstWin: null,
  appRan: null,
  heartOpened: false,
  versionCheck: true,
  lastCheck: null,
  skipped: null,
  skippedUntil: null,
  running: {},
  noticeShown: {},
});

export const stateFile = (home = configHome()) => join(home, FILE);

const isString = (value: unknown): value is string => typeof value === 'string';
const oneOf =
  <T extends string>(...values: T[]) =>
  (value: unknown): value is T | null =>
    value === null || values.includes(value as T);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** `latest` as the check keeps it, or null when it isn't one. */
function asLatest(value: unknown): LatestRelease | null {
  if (!isRecord(value) || !isString(value.version)) return null;
  return {
    version: value.version,
    highlights: validHighlights(value.highlights),
    repository: isString(value.repository) ? value.repository : null,
  };
}

/** Each field's check: a field that fails it reads as its default. */
const isInstall = (value: unknown) =>
  value === null || (isRecord(value) && isString(value.id) && isString(value.since));
const CHECKS: { [K in keyof CommunityState]: (value: unknown) => boolean } = {
  install: isInstall,
  resetAt: (value) => value === null || (isString(value) && !Number.isNaN(Date.parse(value))),
  forgetting: isInstall,
  sharedFrom: (value) => value === null || isString(value),
  usage: oneOf('on', 'off'),
  usageLater: (value) => Array.isArray(value) && value.length <= 2 && value.every(isString),
  letter: oneOf('sent', 'declined'),
  star: oneOf('done', 'declined'),
  firstWin: (value) => value === null || isString(value),
  appRan: (value) => value === null || isString(value),
  heartOpened: (value) => typeof value === 'boolean',
  versionCheck: (value) => typeof value === 'boolean',
  lastCheck: (value) =>
    value === null || (isRecord(value) && isString(value.at) && isString(value.registry)),
  skipped: (value) => value === null || isString(value),
  skippedUntil: (value) => value === null || isString(value),
  running: (value) => isRecord(value) && Object.values(value).every(isString),
  noticeShown: (value) => isRecord(value) && Object.values(value).every(isString),
};

/** The state, each field checked and its default where missing or wrong; a corrupt file reads as empty. */
export function readState(home?: string): CommunityState {
  const state = defaultState();
  try {
    const saved: unknown = JSON.parse(readFileSync(stateFile(home), 'utf8'));
    if (!isRecord(saved)) return state;
    for (const key of Object.keys(CHECKS) as (keyof CommunityState)[])
      if (key in saved && CHECKS[key](saved[key])) Object.assign(state, { [key]: saved[key] });
    if (state.lastCheck)
      state.lastCheck = { ...state.lastCheck, latest: asLatest(state.lastCheck.latest) };
    return state;
  } catch {
    return state;
  }
}

/** The person skipped `version`, and, for a security release put off for a week, the week isn't over. */
export function skipHolds(state: CommunityState, version: string, now = new Date()): boolean {
  if (state.skipped !== version) return false;
  return !state.skippedUntil || now.getTime() < Date.parse(state.skippedUntil);
}

/** Write the whole state atomically: a temporary file, then a rename over the old one. */
export function writeState(state: CommunityState, home = configHome()): void {
  mkdirSync(home, { recursive: true });
  const file = stateFile(home);
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`);
  renameSync(temporary, file);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Read, change and write back in one step. Another `ape` may have written since the read: just
 * before writing, the file is read again and every field this change left alone takes its value
 * there, and a newer reset found there wins. A write in the few milliseconds between that read and
 * the rename can still be lost (no lock), a reset included: the person runs it again.
 */
export function updateState(change: (state: CommunityState) => void, home?: string) {
  const before = readState(home);
  const state = structuredClone(before);
  change(state);
  const now = readState(home);
  for (const key of Object.keys(CHECKS) as (keyof CommunityState)[])
    if (same(state[key], before[key])) Object.assign(state, { [key]: now[key] });
  if (now.resetAt && (!state.resetAt || state.resetAt < now.resetAt))
    Object.assign(state, {
      install: now.install,
      resetAt: now.resetAt,
      sharedFrom: now.sharedFrom,
    });
  writeState(state, home);
  return state;
}

/** `updateState` for what can wait: a read-only config folder never stops the command. */
export function updateQuietly(change: (state: CommunityState) => void, home?: string): void {
  try {
    updateState(change, home);
  } catch {
    // The next run tries again.
  }
}

/** This computer's install ID, made (and dated) the first time it is asked for. */
export function installId(home?: string, now = new Date()): { id: string; since: string } {
  const saved = readState(home).install;
  if (saved) return saved;
  const install = { id: randomUUID(), since: now.toISOString() };
  updateState((state) => {
    state.install = install;
  }, home);
  return install;
}
