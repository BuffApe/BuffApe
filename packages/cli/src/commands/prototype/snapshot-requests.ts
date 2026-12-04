import type { Scene } from '@buffcore/config';
import type { Page, Request, WebSocket } from 'playwright-core';
import type { Run } from './scene.ts';

export interface SceneRequestFacts {
  apiCalls: boolean;
  untrackedRequests: boolean;
}

const origin = (url: URL) => {
  const host = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    ? 'localhost'
    : url.hostname;
  const secure = ['https:', 'wss:'].includes(url.protocol);
  return [host, url.port || (secure ? '443' : '80')].join(':');
};
const apiPath = (url: URL) => /^\/api(?:\/|$)/i.test(url.pathname);

/** Context requests include iframes, workers and requests that fail before receiving a response. */
export function sceneRequests(
  page: Page,
  {
    urls,
    hasAsset,
    requests: found = { apiCalls: false, untrackedRequests: false },
  }: Pick<Run, 'urls' | 'hasAsset' | 'requests'>,
  scene: Scene,
) {
  const api = urls.api ? origin(new URL(urls.api)) : undefined;
  const surfaces = new Set<string>();
  for (const address of [urls.app, urls.admin]) if (address) surfaces.add(origin(new URL(address)));
  const request = (sent: Request) => {
    const url = new URL(sent.url());
    const host = origin(url);
    const resource = sent.resourceType();
    if (host === api || apiPath(url)) found.apiCalls = true;
    // The console reads its own static startup settings. Its public copy is a shared input.
    const settings =
      surfaces.has(host) && url.pathname === '/console.json' && sent.method() === 'GET';
    if (['fetch', 'xhr', 'eventsource', 'ping'].includes(resource) && !settings)
      found.apiCalls = true;
    if (host !== api && ['http:', 'https:'].includes(url.protocol) && !surfaces.has(host))
      found.untrackedRequests = true;
    if (
      host !== api &&
      hasAsset &&
      ['http:', 'https:'].includes(url.protocol) &&
      (['image', 'font', 'media', 'stylesheet'].includes(resource) ||
        (resource === 'script' &&
          (/\.css$/i.test(url.pathname) || /^\/[^/]+\.[cm]?js$/.test(url.pathname))))
    ) {
      try {
        if (!hasAsset(scene, url)) found.untrackedRequests = true;
      } catch {
        found.untrackedRequests = true;
      }
    }
    // A frame can select a different scene's view and props at runtime.
    if (sent.isNavigationRequest() && (url.pathname !== '/_scene' || resource !== 'document'))
      found.untrackedRequests = true;
  };
  const socket = (opened: WebSocket) => {
    const url = new URL(opened.url());
    const host = origin(url);
    if (host === api || apiPath(url)) found.apiCalls = true;
    // Ordinary Vite and Metro development reload sockets have no scene data.
    const hmr = url.pathname === '/hot' || (url.pathname === '/' && url.searchParams.has('token'));
    if (host !== api && (!surfaces.has(host) || !hmr)) found.untrackedRequests = true;
  };
  page.context().on('request', request);
  page.on('websocket', socket);
  page.on('frameattached', () => {
    found.untrackedRequests = true;
  });
  return found;
}
