import { availableParallelism } from 'node:os';
import type { Scene, Surface } from '@buffcore/config';
import { snapshotFailure } from '../ui/snapshot-problems.ts';
import { browserSession, PageLoadError } from './browser.ts';
import { safeLoadFailure, safeLoadLine } from './load-failure.ts';
import { number, t } from './messages.ts';
import type { SnapshotHint } from './report.ts';
import { type Run, type SceneResult, snapScene, warmSurface } from './scene.ts';
import { SceneLoadError, SceneScriptError } from './scene-errors.ts';
import { SceneRenderError, SceneTimeoutError } from './scene-render.ts';
import { SnapshotCheckoutChanged } from './snapshot-checkout.ts';
import { freeMemory, pagesFor } from './snapshot-pace.ts';
import { SnapshotRecovery, SnapshotServerUnavailable } from './snapshot-recovery.ts';
import { SnapshotAccessRefused } from './snapshot-refused.ts';

/** The one line of a render error that may be shown and saved: redacted, or the plain sentence. */
function safeLine(scene: Scene, run: Run, error: Error) {
  if (error instanceof SceneLoadError)
    return safeLoadLine(run.root ?? run.out, scene.key, error.message);
  const safe = snapshotFailure(run.root ?? run.out, [{ scene: scene.key, detail: error.message }]);
  return (safe.findings[0]?.message ?? t('prototype.renderFailed')).slice(0, 300);
}

function renderFailure(scene: Scene, run: Run, error: Error) {
  const loadFailure =
    error instanceof SceneLoadError
      ? safeLoadFailure(run.root ?? run.out, scene.key, error.failure, run)
      : undefined;
  const scriptError =
    error instanceof SceneScriptError
      ? safeLoadFailure(run.root ?? run.out, scene.key, error.failure, run)
      : undefined;
  return {
    ...(loadFailure ? { loadFailure } : {}),
    ...(scriptError ? { scriptError } : {}),
    screenshots: {} as Record<string, string>,
    cut: [] as string[],
    apiCalls: true,
    untrackedRequests: true,
    hints: [] as SnapshotHint[],
    problems: [
      {
        check: 'render' as const,
        scene: scene.key,
        theme: run.product,
        detail: loadFailure?.error ?? safeLine(scene, run, error),
      },
    ],
  };
}

/** Bound Chromium's memory across long snapshots; not a command-line option. */
const RELAUNCH_EVERY = 40;

/**
 * `work` on each item, `workers` at a time; the results in the items' order.
 */
async function atOnce<T, R>(
  items: readonly T[],
  work: (item: T, signal: AbortSignal) => Promise<R>,
  workers: number,
): Promise<R[]> {
  const results: R[] = [];
  const stop = new AbortController();
  let next = 0;
  const worker = async () => {
    try {
      for (let i = next++; !stop.signal.aborted && i < items.length; i = next++)
        results[i] = await work(items[i] as T, stop.signal);
    } catch (error) {
      stop.abort(error);
    }
  };
  await Promise.all(Array.from({ length: workers }, worker));
  stop.signal.throwIfAborted();
  return results;
}

/** Draw a scene, keeping its own failures in the results. */
async function snapOne(
  recovery: SnapshotRecovery,
  session: ReturnType<typeof browserSession>,
  scene: Scene,
  run: Run,
  signal: AbortSignal,
  warmFailure?: SceneResult,
) {
  if (!warmFailure) console.log(t('prototype.sceneStart', { scene: scene.key }));
  const retry = { page: false, server: false, timeout: false, render: false as false | Error };
  const draw = async (target: Run): Promise<SceneResult> => {
    if (warmFailure) return warmFailure;
    // A scene drawn again says so, passed or not; after a render error, with that first error.
    const marked = (result: SceneResult): SceneResult => {
      if (retry.render)
        return { ...result, retried: true, retryError: safeLine(scene, target, retry.render) };
      return retry.timeout ? { ...result, retried: true } : result;
    };
    try {
      return marked(await recovery.load(session, scene, target, signal, snapScene, retry));
    } catch (error) {
      signal.throwIfAborted();
      // After a render error, a page that does not load fails its scene, not the run.
      if (error instanceof SceneRenderError || (retry.render && error instanceof PageLoadError))
        return marked(renderFailure(scene, target, error));
      if (error instanceof SnapshotServerUnavailable || error instanceof SnapshotAccessRefused)
        throw error;
      throw new Error(
        t('prototype.sceneFailed', {
          scene: scene.key,
          detail: String(error),
          retry: retry.page || retry.render ? t('prototype.retried') : '',
        }),
        { cause: error },
      );
    }
  };
  const found = await (run.saveScene ? run.saveScene(scene, run, draw) : draw(run));
  const result =
    run.photosOnly && found.problems.length === 0
      ? t('prototype.remade')
      : t('prototype.problems', { count: number(found.problems.length) });
  console.log(
    t('prototype.sceneResult', {
      title: scene.title,
      result,
      retry: retry.server ? t('prototype.serverRetried') : retry.page ? t('prototype.retried') : '',
    }),
  );
  return found;
}

export interface SnapOptions {
  /** Pages at once; undefined is `pagesFor` the cores and the free memory now. */
  pages?: number | undefined;
}

/**
 * Snapshot each scene. The results are in the scenes' order, including findings and render failures.
 * The interval argument is a test seam; production always uses `RELAUNCH_EVERY`.
 */
export async function snapAll(
  scenes: readonly Scene[],
  run: Run,
  interval = RELAUNCH_EVERY,
  { pages }: SnapOptions = {},
) {
  run.checkCheckout?.();
  if (scenes.length === 0) return [];
  const workers = pagesFor(
    availableParallelism(),
    freeMemory(),
    pages,
    scenes.some((scene) => scene.surface === 'admin'),
  );
  const session = run.session ?? browserSession();
  const recovery = new SnapshotRecovery();
  const snapped: SceneResult[] = [];
  // The same scene can open in warm-up and in a retry. Any of those requests count.
  const attempts = new Map(
    scenes.map(({ key }) => [
      key,
      { ...run, requests: { apiCalls: false, untrackedRequests: false } },
    ]),
  );
  try {
    const surfaces = new Map<Surface, Scene>();
    for (const scene of scenes)
      if (!surfaces.has(scene.surface) && (!run.warmScenes || run.warmScenes.has(scene.key)))
        surfaces.set(scene.surface, scene);
    const failed = new Map<string, ReturnType<typeof renderFailure>>();
    await atOnce(
      [...surfaces.values()],
      async (scene, signal) => {
        console.log(t('prototype.warming', { surface: scene.surface }));
        try {
          await recovery.load(session, scene, attempts.get(scene.key) ?? run, signal, warmSurface, {
            page: false,
            server: false,
          });
        } catch (error) {
          signal.throwIfAborted();
          if (error instanceof PageLoadError || error instanceof SceneTimeoutError)
            console.log(t('prototype.warmFailed', { surface: scene.surface }));
          else if (error instanceof SceneRenderError)
            failed.set(scene.key, renderFailure(scene, run, error));
          else throw error;
        }
      },
      surfaces.size,
    );
    for (let start = 0; start < scenes.length; start += interval) {
      if (start > 0) {
        console.log(t('prototype.relaunching', { count: number(start) }));
        await session.relaunch();
      }
      run.checkCheckout?.();
      snapped.push(
        ...(await atOnce(
          scenes.slice(start, start + interval),
          (scene, signal) =>
            snapOne(
              recovery,
              session,
              scene,
              attempts.get(scene.key) ?? run,
              signal,
              failed.get(scene.key),
            ),
          workers,
        )),
      );
    }
    return snapped;
  } catch (error) {
    if (!(error instanceof SnapshotCheckoutChanged)) run.checkCheckout?.();
    throw error;
  } finally {
    if (!run.session) await session.close();
  }
}
