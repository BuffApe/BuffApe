import type { Scene } from '@buffcore/config';
import type { Page, Request, Response, WebSocket } from 'playwright-core';
import type { Run } from './scene.ts';

export interface SceneRequestFacts {
  apiCalls: boolean;
  untrackedRequests: boolean;
}

export type RequestCoverage = (
  scene: Scene,
  url: URL,
  kind: string,
  response?: Response,
) => boolean | Promise<boolean>;

const origin = (url: URL) => {
  const host = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    ? 'localhost'
    : url.hostname;
  const secure = ['https:', 'wss:'].includes(url.protocol);
  return [host, url.port || (secure ? '443' : '80'), secure].join(':');
};
const apiPath = (url: URL) => /^\/api(?:\/|$)/i.test(url.pathname);

/** Every load's coverage check, by the facts it adds to: a scene's facts are a union over its loads. */
const loads = new WeakMap<SceneRequestFacts, (() => Promise<void>)[]>();

/**
 * Wait for the coverage of every load that added to these facts, failed loads included. A settled
 * load is forgotten: its checks hold the page's requests, and a run keeps every scene's facts.
 */
export async function settleRequests(facts: SceneRequestFacts) {
  const settled = loads.get(facts) ?? [];
  for (const finish of settled) await finish();
  const later = (loads.get(facts) ?? []).filter((finish) => !settled.includes(finish));
  if (later.length) loads.set(facts, later);
  else loads.delete(facts);
}

/** How many loads of these facts are still to settle: the test's view of what a run holds. */
export const unsettledLoads = (facts: SceneRequestFacts) => loads.get(facts)?.length ?? 0;

/**
 * Context requests include iframes, workers and requests that fail before receiving a response.
 * `look()` starts a look: more than one navigation of the page within a look is not tracked.
 */
export function sceneRequests(
  page: Page,
  {
    urls,
    coversRequest,
    requests: found = { apiCalls: false, untrackedRequests: false },
  }: Pick<Run, 'urls' | 'coversRequest' | 'requests'>,
  scene: Scene,
) {
  const api = urls.api ? origin(new URL(urls.api)) : undefined;
  const surface = origin(new URL(urls[scene.surface]));
  const pending = new Map<Request, Promise<boolean> | undefined>();
  const validated = new Map<string, Promise<boolean>>();
  const sockets: Promise<boolean>[] = [];
  const known = async (url: URL, kind: string, response?: Response) => {
    try {
      return (await coversRequest?.(scene, url, kind, response)) === true;
    } catch {
      return false;
    }
  };
  const request = (sent: Request) => {
    const url = new URL(sent.url());
    const host = origin(url);
    const resource = sent.resourceType();
    if (host === api || apiPath(url)) found.apiCalls = true;
    // The console reads its own static startup settings. Its public copy is a shared input.
    const settings =
      host === surface &&
      url.pathname === '/console.json' &&
      !url.search &&
      sent.method() === 'GET';
    if (['fetch', 'xhr', 'eventsource', 'ping'].includes(resource) && !settings)
      found.apiCalls = true;
    if (host === api) return;
    if (
      host !== surface ||
      sent.method() !== 'GET' ||
      !['http:', 'https:'].includes(url.protocol)
    ) {
      found.untrackedRequests = true;
    } else pending.set(sent, undefined);
  };
  const socket = (opened: WebSocket) => {
    const url = new URL(opened.url());
    const host = origin(url);
    if (host === api || apiPath(url)) found.apiCalls = true;
    if (host !== api)
      sockets.push(host === surface ? known(url, 'websocket') : Promise.resolve(false));
  };
  page.context().on('request', request);
  page.context().on('response', (response) => {
    const sent = response.request();
    if (!pending.has(sent)) return;
    const url = new URL(sent.url());
    const key = `${sent.resourceType()} ${url.href}`;
    const covered =
      response.status() === 304 ? validated.get(key) : known(url, sent.resourceType(), response);
    pending.set(sent, covered);
    if (covered) validated.set(key, covered);
  });
  page.on('websocket', socket);
  let navigations = 0;
  page.on('request', (sent) => {
    if (sent.isNavigationRequest() && ++navigations > 1) found.untrackedRequests = true;
  });
  page.on('frameattached', () => {
    found.untrackedRequests = true;
  });
  const finish = async () => {
    const total = pending.size + sockets.length;
    const checks = await Promise.all([...pending.values(), ...sockets]);
    if (total !== pending.size + sockets.length || checks.some((covered) => !covered))
      found.untrackedRequests = true;
  };
  loads.set(found, [...(loads.get(found) ?? []), finish]);
  return {
    facts: found,
    finish,
    look: () => {
      navigations = 0;
    },
  };
}
