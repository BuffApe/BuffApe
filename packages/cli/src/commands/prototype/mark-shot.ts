/// <reference lib="dom" />
// A picture of one marked screen: the snapshot's browser opens the running app at the device's
// size and step, draws the person's marks on it, numbered, and shoots what is on the screen.
import type { MarkShotBody } from '@buffcore/contracts/workbench';
import type { Browser } from 'playwright-core';

/** How long the page's own requests get to settle before the picture is taken (ms). */
const SETTLE = 5_000;

/** The running app's prototype home at the marked step or data, as the studio frames it. */
export function shotAddress(app: string, body: MarkShotBody, navigation: string): URL {
  const url = new URL(app);
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/prototype`;
  url.search = new URLSearchParams({
    embed: '1',
    apeNav: navigation,
    studioPreview: '1',
    locale: body.locale,
    mode: body.mode,
    ...(body.journey ? { journey: body.journey, step: String(body.step ?? 0) } : {}),
    ...(body.data ? { data: body.data } : {}),
  }).toString();
  url.hash = '';
  return url;
}

/**
 * Runs inside the page (Playwright sends its source): one layer over the screen with each mark,
 * an area dashed, a drawing as its line, and every mark's number in a dot. Only numbers are drawn:
 * a note never reaches the page. The colors are fixed, not the app's: they must read on any app.
 */
export function drawMarks(marks: MarkShotBody['marks']) {
  const svg = 'http://www.w3.org/2000/svg';
  const layer = document.createElementNS(svg, 'svg');
  layer.setAttribute('width', String(window.innerWidth));
  layer.setAttribute('height', String(window.innerHeight));
  layer.setAttribute(
    'style',
    'position:fixed;inset:0;z-index:2147483647;pointer-events:none;overflow:visible',
  );
  const add = (name: string, attributes: Record<string, string | number>) => {
    const node = document.createElementNS(svg, name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    layer.appendChild(node);
    return node;
  };
  const line = { fill: 'none', stroke: '#2563eb', 'stroke-linecap': 'round' };
  for (const mark of marks) {
    if (mark.kind === 'area' && mark.box)
      add('rect', {
        ...line,
        x: mark.box.x,
        y: mark.box.y,
        width: mark.box.w,
        height: mark.box.h,
        rx: 4,
        'stroke-width': 2,
        'stroke-dasharray': '6 4',
      });
    if (mark.kind === 'draw' && mark.points)
      add('polyline', {
        ...line,
        points: mark.points.map(([x, y]) => `${x},${y}`).join(' '),
        'stroke-width': 3,
        'stroke-linejoin': 'round',
      });
    const [x, y] = mark.box ? [mark.box.x, mark.box.y] : (mark.points?.[0] ?? [0, 0]);
    add('circle', { cx: x, cy: y, r: 12, fill: '#2563eb', stroke: '#ffffff', 'stroke-width': 2 });
    const label = add('text', {
      x,
      y,
      fill: '#ffffff',
      'font-family': 'system-ui, sans-serif',
      'font-size': 12,
      'font-weight': 700,
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
    });
    label.textContent = String(mark.n);
  }
  document.body.appendChild(layer);
}

/** The whole picture (load, fonts, marks and the shot itself) is done within this, or refused (ms). */
export const SHOT_LIMIT = 30_000;

/** The shot took longer than its limit: its context was closed. */
export class ShotTimeout extends Error {}
/** A WebSocket address on the app's own origin: ws for http, wss for https, the same host. */
export function sameHost(socket: URL, app: URL) {
  const scheme = { 'ws:': 'http:', 'wss:': 'https:' }[socket.protocol];
  return scheme === app.protocol && socket.host === app.host;
}

/** The page left the app's own address before the shot. */
export class ShotMoved extends Error {}

/**
 * Runs inside the page: scrolls the page, and its tallest scroller, as the app was scrolled when
 * marked (the same rule finds the scroller as the app's own answer does).
 */
export function scrollTo(scroll: NonNullable<MarkShotBody['scroll']>) {
  window.scrollTo(scroll.page.x, scroll.page.y);
  let tallest: Element | undefined;
  let most = 0;
  const all = document.body?.querySelectorAll('*') ?? [];
  for (let i = 0; i < all.length && i < 20_000; i++) {
    const el = all[i] as Element;
    const room = el.scrollHeight - el.clientHeight;
    if (room > most && /auto|scroll|overlay/.test(getComputedStyle(el).overflowY)) {
      most = room;
      tallest = el;
    }
  }
  tallest?.scrollTo(scroll.inner.x, scroll.inner.y);
}

/**
 * Opens `url` at the marked size in a fresh context, scrolled as marked, draws the marks and returns
 * the PNG, all within `limit` ms. The context reaches only the app's own origin: any request to
 * another host is refused, and a page that left the address (a redirect) is not shot.
 */
export async function shootMarks(
  browser: Browser,
  url: URL,
  body: MarkShotBody,
  limit = SHOT_LIMIT,
): Promise<Buffer> {
  const context = await browser.newContext({
    viewport: body.view,
    deviceScaleFactor: 1,
    colorScheme: body.mode,
    locale: body.locale,
    serviceWorkers: 'block',
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ShotTimeout(`no picture within ${limit} ms`)), limit);
  });
  const shot = async () => {
    // tsx names functions with `__name`; functions sent to the page need it there too.
    await context.addInitScript({ content: 'globalThis.__name = (fn) => fn;' });
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort(),
    );
    // A WebSocket to another host is closed before it connects; the app's own goes through.
    await context.routeWebSocket(
      (socket) => !sameHost(socket, url),
      (socket) => socket.close(),
    );
    const page = await context.newPage();
    await page.goto(url.href, { waitUntil: 'load', timeout: limit });
    await page.waitForLoadState('networkidle', { timeout: SETTLE }).catch(() => undefined);
    await page.evaluate(() => document.fonts?.ready.then(() => true));
    if (body.scroll) await page.evaluate(scrollTo, body.scroll);
    await page.evaluate(drawMarks, body.marks);
    if (new URL(page.url()).origin !== url.origin)
      throw new ShotMoved(`the page left ${url.origin}`);
    return await page.screenshot({ animations: 'disabled', type: 'png' });
  };
  const running = shot();
  running.catch(() => undefined);
  try {
    return await Promise.race([running, expired]);
  } finally {
    clearTimeout(timer);
    // Closing the context ends whatever the shot was still waiting for.
    await context.close().catch(() => undefined);
  }
}
