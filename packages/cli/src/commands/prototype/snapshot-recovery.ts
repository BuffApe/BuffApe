import { setTimeout as delay } from 'node:timers/promises';
import type { Scene } from '@buffcore/config';
import type { Browser } from 'playwright-core';
import { readDevRecord } from '../stop.ts';
import { type browserSession, ConnectionRefused, PageLoadError } from './browser.ts';
import { number, t } from './messages.ts';
import type { Run } from './scene.ts';
import { SCENE_TIMEOUT_MS, SceneRenderError, SceneTimeoutError } from './scene-render.ts';

const SERVER_WAIT = 30_000;
export const recoveryClock = {
  now: () => performance.now(),
  sleep: (ms: number, signal: AbortSignal) => delay(ms, undefined, { signal }),
};

function devOrigin(url: string) {
  const address = new URL(url);
  if (['localhost', '127.0.0.1', '[::1]'].includes(address.hostname))
    address.hostname = 'localhost';
  return address.origin;
}

/** How a server ended: the run's own record first, then `ape dev`'s. */
function exitStatus(run: Pick<Run, 'root' | 'serverExit'>, server: string | undefined) {
  let ended = server ? run.serverExit?.(server) : undefined;
  if (!ended && run.root && server) {
    const record = readDevRecord(run.root);
    const child = Array.isArray(record?.children)
      ? record.children.find((entry) => entry?.name === server)
      : undefined;
    ended = child ? { code: child.exitCode, signal: child.signal } : undefined;
  }
  return typeof ended?.code === 'number' && Number.isInteger(ended.code)
    ? t('prototype.serverExitCode', { code: number(ended.code) })
    : typeof ended?.signal === 'string' && /^SIG[A-Z0-9]+$/.test(ended.signal)
      ? t('prototype.serverSignal', { signal: ended.signal })
      : t('prototype.serverStatusUnknown');
}

/** A server the run started has ended: the problem names it and how it ended. */
export function serverDown(scene: Scene, server: string, run: Pick<Run, 'root' | 'serverExit'>) {
  return new SnapshotServerUnavailable([
    {
      scene: scene.key,
      detail: t('prototype.serverUnavailable', {
        server,
        status: exitStatus(run, server),
        scene: scene.key,
      }),
    },
  ]);
}

function problem(scene: Scene, run: Run, origin: string) {
  const server =
    origin === devOrigin(run.urls[scene.surface])
      ? scene.surface
      : Object.entries(run.urls).find(
          ([, address]) => address && devOrigin(address) === origin,
        )?.[0];
  const status = exitStatus(run, server);
  return {
    scene: scene.key,
    detail: t('prototype.serverUnavailable', {
      server: server ?? t('prototype.serverUnknown'),
      status,
      scene: scene.key,
    }),
  };
}

export class SnapshotServerUnavailable extends Error {
  readonly problems: ReturnType<typeof problem>[];

  constructor(problems: ReturnType<typeof problem>[]) {
    super(problems[0]?.detail);
    this.problems = problems;
  }
}

type Attempt<T> = (browser: Browser, scene: Scene, run: Run, signal: AbortSignal) => Promise<T>;

/** Concurrent refusals share one deadline. Keep the first scene for each origin in the failure. */
export class SnapshotRecovery {
  private readonly pending = new Map<Scene, string>();
  private until = 0;
  private expired?: SnapshotServerUnavailable;

  private failure(run: Run) {
    if (this.expired) return this.expired;
    const origins = new Map<string, Scene>();
    for (const [scene, url] of this.pending) {
      const origin = devOrigin(url);
      if (!origins.has(origin)) origins.set(origin, scene);
    }
    this.expired = new SnapshotServerUnavailable(
      [...origins].map(([origin, scene]) => problem(scene, run, origin)),
    );
    return this.expired;
  }

  async load<T>(
    session: ReturnType<typeof browserSession>,
    scene: Scene,
    run: Run,
    signal: AbortSignal,
    work: Attempt<T>,
    // `timeout` and `render` left out (the warm-up): neither retries. `render` keeps the first error.
    retry: { page: boolean; server: boolean; timeout?: boolean; render?: false | Error },
  ): Promise<T> {
    const left = () => this.until - recoveryClock.now();
    let timeout = run.sceneTimeout ?? SCENE_TIMEOUT_MS;
    try {
      for (;;) {
        signal.throwIfAborted();
        if (retry.server && left() <= 0) throw this.failure(run);
        let deadline: AbortSignal | undefined;
        try {
          const browser = await session.get();
          signal.throwIfAborted();
          const limit = retry.server ? Math.min(left(), timeout) : undefined;
          if (limit !== undefined && limit <= 0) throw this.failure(run);
          deadline =
            limit === undefined ? undefined : AbortSignal.timeout(Math.max(1, Math.floor(limit)));
          const active = deadline ? AbortSignal.any([signal, deadline]) : signal;
          const attempt =
            limit !== undefined || retry.timeout ? { ...run, sceneTimeout: limit ?? timeout } : run;
          return await work(browser, scene, attempt, active);
        } catch (error) {
          signal.throwIfAborted();
          // Include a refusal that arrives as the shared deadline expires.
          if (error instanceof PageLoadError && error instanceof ConnectionRefused) {
            if (this.pending.size === 0) this.until = recoveryClock.now() + SERVER_WAIT;
            this.pending.set(scene, error.url);
            retry.server = true;
            if (left() <= 0) throw this.failure(run);
            await recoveryClock.sleep(Math.min(left(), 1000), signal);
            continue;
          }
          if (retry.server && (deadline?.aborted || left() <= 0)) throw this.failure(run);
          if (error instanceof SceneTimeoutError) {
            if (retry.timeout === false && !retry.render) {
              retry.timeout = true;
              timeout *= 2;
              continue;
            }
          } else if (error instanceof SceneRenderError) {
            // One retry in all: none after a page or timeout retry, and none after this one.
            if (retry.render === false && !retry.timeout && !retry.page) {
              retry.render = error;
              continue;
            }
          }
          if (!(error instanceof PageLoadError) || retry.page || retry.render) throw error;
          retry.page = true;
        }
      }
    } finally {
      this.pending.delete(scene);
    }
  }
}
