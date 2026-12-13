import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  checkBatch,
  checkEvent,
  type EventName,
  type EventProps,
  MAX_BATCH,
  type Surface,
} from '@buffcore/analytics';
import { communityHome, surfaceOf } from './community-home.ts';
import { installId, readState, updateState } from './community-state.ts';
import { appendLog, dropQueued, type LogEntry, readLog, writeLog } from './usage-log.ts';
import { BUFFCORE_RELEASE } from './version.ts';

/**
 * Usage sharing in `ape` (C7). Every event goes through `track`, which checks it against
 * `@buffcore/analytics`'s one list and does nothing unless the person said yes and no off switch
 * is set. Events wait in the log (`usage-log.ts`); `flushUsage` sends them from this process,
 * never from a browser, in batches of at most 100 to `<home>/api/usage` (contract 3).
 *
 * Who asked: the studio's server sends `studio`; an `ape` command sends `agent` when
 * `APE_SURFACE=agent` (set in the agent's settings, as for the letter) and `terminal` otherwise;
 * every `ape mcp` tool is `agent`.
 */

export interface UsageOptions {
  env?: NodeJS.ProcessEnv;
  /** The config folder (`configHome()` when absent). */
  home?: string;
  /** The project folder, for its `project` ID (the current folder when absent). */
  root?: string;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
}

/** Why sharing is off whatever the answer: each set switch, in this order. */
export type OffSwitch = 'DO_NOT_TRACK' | 'APE_USAGE' | 'CI' | 'APE_COMMUNITY_URL';

const set = (value: string | undefined) =>
  !!value && value !== '0' && value.toLowerCase() !== 'false';

export function offSwitches(env: NodeJS.ProcessEnv = process.env): OffSwitch[] {
  const off: OffSwitch[] = [];
  if (set(env.DO_NOT_TRACK)) off.push('DO_NOT_TRACK');
  if (env.APE_USAGE === '0') off.push('APE_USAGE');
  if (set(env.CI)) off.push('CI');
  if (!communityHome(env)) off.push('APE_COMMUNITY_URL');
  return off;
}

/** Sharing is on: the person said yes, no switch turns it off, and no forget is unfinished. */
export function sharing({ env = process.env, home }: UsageOptions = {}): boolean {
  const { usage, forgetting } = readState(home);
  return offSwitches(env).length === 0 && usage === 'on' && !forgetting;
}

/** One random ID per studio start or command run. */
const session = randomUUID();
const DAY = 24 * 60 * 60 * 1000;
/** A few hundred a day, as the contract asks. */
export const DAILY = 300;
const EVERY = 5 * 60 * 1000;
let slowUntil = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

let processSurface: Surface | undefined;
/** The studio's server says `studio` once at start, for every event its process records. */
export const setSurface = (surface: Surface | undefined) => {
  processSurface = surface;
};

type Props<N extends EventName> = Omit<EventProps<N>, 'surface'> & { surface?: Surface };

/** Record one event, when sharing is on; it leaves with the next batch. */
export function track<N extends EventName>(name: N, props: Props<N>, options: UsageOptions = {}) {
  try {
    const { env = process.env, home, now = () => new Date() } = options;
    if (!sharing(options)) return;
    const event = checkEvent({
      name,
      at: now().toISOString(),
      props: { surface: processSurface ?? surfaceOf(env), ...props },
    });
    if (!event) return;
    appendLog(event, home);
    timer ??= setTimeout(() => {
      timer = undefined;
      void flushUsage(options);
    }, EVERY).unref();
  } catch {
    // Usage never stops the person's work.
  }
}

/** The project's ID, kept in its `.ape/` folder (ignored by git); none outside a project. */
export function projectId(root = process.cwd()): string | undefined {
  if (!existsSync(join(root, 'buffcore.config.ts'))) return undefined;
  const file = join(root, '.ape', 'usage-project');
  try {
    const saved = readFileSync(file, 'utf8').trim();
    if (saved) return saved;
  } catch {}
  const id = randomUUID();
  mkdirSync(join(root, '.ape'), { recursive: true });
  writeFileSync(file, `${id}\n`);
  return id;
}

export type FlushResult = 'off' | 'sent' | 'empty' | 'slow' | 'failed';

/**
 * Marks what waited over a day, or past today's share, as dropped; returns what may go now. The
 * share counts what was sent in the last day by when it was sent (`sentAt`).
 */
function due(log: LogEntry[], now: number): LogEntry[] {
  let sentToday = log.filter(
    (e) => e.state === 'sent' && now - Date.parse(e.sentAt ?? e.at) < DAY,
  ).length;
  return log.filter((entry) => {
    if (entry.state !== 'queued') return false;
    if (now - Date.parse(entry.at) >= DAY || sentToday >= DAILY) {
      entry.state = 'dropped';
      return false;
    }
    sentToday++;
    return true;
  });
}

/** Sends what waits, a batch at a time, within `timeout` ms; a failure leaves it queued. */
export async function flushUsage(options: UsageOptions = {}, timeout = 5000): Promise<FlushResult> {
  const { env = process.env, home, fetch = globalThis.fetch, now = () => new Date() } = options;
  const site = communityHome(env);
  if (!site || !sharing(options)) {
    // Recorded while sharing was on, waiting now that it isn't: it never leaves.
    dropQueued(home);
    return 'off';
  }
  if (now().getTime() < slowUntil) return 'slow';
  const log = readLog(home);
  const ready = due(log, now().getTime());
  let result: FlushResult = 'empty';
  const install = installId(home, now());
  try {
    for (let start = 0; start < ready.length; start += MAX_BATCH) {
      // Read the answer and the ID again before each batch: off, a forget or a new ID stops the rest.
      if (!sharing(options) || readState(home).install?.id !== install.id) {
        result = 'off';
        break;
      }
      const batch = ready.slice(start, start + MAX_BATCH);
      const { events } = checkBatch(batch.map(({ name, at, props }) => ({ name, at, props })));
      const project = projectId(options.root);
      const res = await fetch(`${site}/api/usage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          install,
          session,
          ...(project ? { project } : {}),
          version: BUFFCORE_RELEASE,
          events,
        }),
        signal: AbortSignal.timeout(timeout),
      });
      if (res.status === 429) slowUntil = now().getTime() + EVERY;
      if (res.status !== 202) {
        result = res.status === 429 ? 'slow' : 'failed';
        break;
      }
      const sentAt = now().toISOString();
      for (const entry of batch) Object.assign(entry, { state: 'sent', sentAt });
      result = 'sent';
      if (!readState(home).sharedFrom)
        updateState((state) => {
          if (state.install?.id === install.id) state.sharedFrom ??= install.id;
        }, home);
    }
  } catch {
    result = 'failed';
  }
  // Read again before writing: another `ape` may have added events while this one sent, or
  // dropped them (off, reset): what the home took is `sent` whatever happened meanwhile.
  const changed = new Map(log.filter((e) => e.state !== 'queued').map((e) => [keyOf(e), e]));
  writeLog(
    readLog(home).map((e) => {
      const found = changed.get(keyOf(e));
      const done =
        e.state === 'queued' || (e.state === 'dropped' && found?.state === 'sent')
          ? found
          : undefined;
      return done
        ? { ...e, state: done.state, ...(done.sentAt ? { sentAt: done.sentAt } : {}) }
        : e;
    }),
    home,
  );
  return result;
}

const keyOf = ({ name, at, props }: LogEntry) => JSON.stringify([name, at, props]);

/** For tests: forget a 429's wait. */
export const resetUsageSender = () => {
  slowUntil = 0;
  if (timer) clearTimeout(timer);
  timer = undefined;
};
