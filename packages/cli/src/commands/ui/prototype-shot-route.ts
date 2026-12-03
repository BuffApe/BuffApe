// `POST /api/prototype/shot`: a picture of the running app at one marked screen and device, with the
// marks drawn, for the one message that sends them. The snapshot's own browser (Playwright's
// headless Chromium) opens only this studio's app address; nothing from the request names a host.
import { randomUUID } from 'node:crypto';
import { type MarkShotBody, markShotBody, workbenchApi } from '@buffcore/contracts/workbench';
import type { Browser } from 'playwright-core';
import { launchBrowser } from '../prototype/browser.ts';
import { shootMarks, shotAddress } from '../prototype/mark-shot.ts';
import { commandT as t } from './commands.ts';
import type { UiRoute } from './routes.ts';
import type { UiServerOptions } from './server.ts';

/** The body: a few marks of numbers; a drawing's points are the largest part. */
const BODY_LIMIT = 200_000;
/** A picture past this is not sent (a chat image's limit, in base64 characters). */
const PICTURE_LIMIT = 5 * 1024 * 1024;
/** The browser closes when no picture was asked for this long (ms). */
const IDLE = 60_000;

export type Shooter = (url: URL, body: MarkShotBody) => Promise<Buffer>;

/** At most this many pictures are taken at once; the others wait their turn. */
export const SHOTS_AT_ONCE = 2;

/**
 * One browser for the studio's pictures, launched once however many ask at the same moment, with
 * at most SHOTS_AT_ONCE pictures taken at a time, and closed when no picture was asked for a while.
 */
export function browserShooter(
  launch = launchBrowser,
  shot: typeof shootMarks = shootMarks,
): Shooter & { close: () => Promise<void> } {
  let browser: Promise<Browser> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = 0;
  const waiting: (() => void)[] = [];
  const close = async () => {
    const open = browser;
    browser = undefined;
    await (await open?.catch(() => undefined))?.close();
  };
  const opened = async () => {
    const current = browser ?? launch();
    browser = current;
    const ready = await current.catch((error) => {
      if (browser === current) browser = undefined;
      throw error;
    });
    if (ready.isConnected()) return ready;
    // Gone (a crash): the first to see it launches again, the others share that launch.
    if (browser === current) browser = launch();
    return opened();
  };
  const shoot = async (url: URL, body: MarkShotBody) => {
    clearTimeout(timer);
    // A finished shot hands its place straight to the next in line.
    if (running < SHOTS_AT_ONCE) running += 1;
    else await new Promise<void>((turn) => waiting.push(turn));
    try {
      return await shot(await opened(), url, body);
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running -= 1;
      if (!running) {
        timer = setTimeout(() => void close(), IDLE);
        timer.unref?.();
      }
    }
  };
  return Object.assign(shoot, { close });
}

export function prototypeShotRoute(
  options: Pick<UiServerOptions, 'stack'>,
  shutdown?: AbortSignal,
  shoot: Shooter = browserShooter(),
): UiRoute {
  const closable = shoot as Partial<ReturnType<typeof browserShooter>>;
  shutdown?.addEventListener('abort', () => void closable.close?.(), { once: true });
  return {
    method: 'POST',
    path: workbenchApi.prototypeShot as `/api/${string}`,
    right: 'build',
    origin: true,
    handle: async ({ body }) => {
      const request = markShotBody.safeParse(await body(BODY_LIMIT).catch(() => undefined));
      if (!request.success) return { status: 400, body: { error: t('ui.shot.invalid') } };
      const stack = options.stack.info();
      if (!stack.answers?.app) return { status: 409, body: { error: t('ui.shot.notRunning') } };
      try {
        const png = await shoot(shotAddress(stack.app, request.data, randomUUID()), request.data);
        const data = png.toString('base64');
        if (data.length > PICTURE_LIMIT) throw new Error('too large');
        return { status: 200, body: { type: 'image/png', data } };
      } catch (error) {
        const reason = (error instanceof Error ? error.message : String(error)).split('\n')[0];
        return { status: 503, body: { error: t('ui.shot.failed', { reason }) } };
      }
    },
  };
}
