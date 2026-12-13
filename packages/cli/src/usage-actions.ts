import { type Install, type InstallStore, reset, type Settled, settle } from '@buffcore/analytics';
import { communityHome } from './community-home.ts';
import { readState, updateState } from './community-state.ts';
import { track, type UsageOptions } from './usage.ts';
import { dropQueued, readLog, writeLog } from './usage-log.ts';

/**
 * The person's usage acts (C7): the answer, a new ID, and deleting what was sent (contract 4).
 * `on` and `forget` are the person's own act, from `ape usage` or the studio's buttons: nothing
 * calls them on its own. Off never needs approval and stops sending at once (`sharing` reads it).
 */

/**
 * Off also drops what waits: nothing recorded before it leaves after a later `on`. On while a
 * forget is unfinished keeps the answer, but nothing is sent until the forget succeeds (`sharing`).
 */
export function setUsage(answer: 'on' | 'off', home?: string): void {
  updateState((state) => {
    state.usage = answer;
  }, home);
  if (answer === 'off') dropQueued(home);
}

/** The settings file's copy of the install ID. */
const fileStore = (home?: string): InstallStore => ({
  read: () => readState(home).install,
  write: (install) =>
    updateState((state) => {
      state.install = install;
    }, home),
});

/** A copy held only for this call: the studio page's, handed to its server. */
const heldStore = (value: Install | null) => {
  let held = value;
  return { read: () => held, write: (install: Install) => (held = install) } as InstallStore;
};

/**
 * C5's rule over the settings file and the copy the studio page sent; when the two differed,
 * `install_merged { from }` names the replaced ID.
 */
export function settleInstall(page: Install | null, options: UsageOptions = {}): Settled {
  // A copy dated before the last reset or forget is the ID the person replaced: it never wins.
  const { resetAt } = readState(options.home);
  const stale = !!page && !!resetAt && Date.parse(page.since) < Date.parse(resetAt);
  const settled = settle(fileStore(options.home), heldStore(stale ? null : page), options.now?.());
  if (settled.merged) track('install_merged', { from: settled.merged, surface: 'studio' }, options);
  return settled;
}

/**
 * A new ID, with no merge; the studio page keeps the one this answers. What waits is dropped, so
 * nothing recorded under the old ID leaves under the new one; `resetAt` keeps older copies out.
 */
export function resetId(options: UsageOptions = {}): Install {
  const { home } = options;
  const install = reset(heldStore(null), heldStore(null), options.now?.());
  updateState((state) => {
    state.install = install;
    state.resetAt = install.since;
    state.sharedFrom = null;
  }, home);
  dropQueued(home);
  return install;
}

export type ForgetResult = 'forgotten' | 'off' | 'failed';

/**
 * `POST <home>/api/usage/forget` (contract 4) whenever something may have left under this ID: the
 * home took a batch (`sharedFrom`), the log holds a `sent` entry, or the answer is on. Only an ID
 * nothing ever left under is forgotten locally. Before asking, `forgetting` marks the ID in the
 * settings file: every `ape` stops recording and sending until the home answers. On 202, or with
 * nothing to ask, the sent entries leave the local log, what waits is dropped, the ID is replaced
 * (`resetId`) and the mark cleared. A failure keeps the mark and the old ID: the next forget asks
 * again for it. It asks even under DO_NOT_TRACK, APE_USAGE=0 or CI: it is the person's own request.
 * Events sent under an ID reset earlier can't be named from here.
 */
export async function forgetUsage(options: UsageOptions = {}): Promise<ForgetResult> {
  const { env = process.env, home, fetch = globalThis.fetch } = options;
  const { install, usage, sharedFrom, forgetting } = readState(home);
  const sent = readLog(home).some((entry) => entry.state === 'sent');
  const asked = forgetting ?? (install && (usage === 'on' || sharedFrom || sent) ? install : null);
  if (asked) {
    const site = communityHome(env);
    if (!site) return 'off';
    updateState((state) => {
      state.forgetting = asked;
    }, home);
    try {
      const res = await fetch(`${site}/api/usage/forget`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ install: asked }),
        signal: AbortSignal.timeout(5000),
      });
      if (res.status !== 202) return 'failed';
    } catch {
      return 'failed';
    }
  }
  writeLog(
    readLog(home)
      .filter((entry) => entry.state !== 'sent')
      .map((entry) => (entry.state === 'queued' ? { ...entry, state: 'dropped' as const } : entry)),
    home,
  );
  resetId(options);
  updateState((state) => {
    state.forgetting = null;
  }, home);
  return 'forgotten';
}
