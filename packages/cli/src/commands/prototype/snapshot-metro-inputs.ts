import { resolve } from 'node:path';
import type { Response } from 'playwright-core';
import { sha256 } from './snapshot-hashes.ts';
import { matchesBytes, servedBytes } from './snapshot-served-inputs.ts';

const webQuery = new URLSearchParams({
  platform: 'web',
  dev: 'true',
  hot: 'false',
  lazy: 'true',
  'transform.engine': 'hermes',
  'transform.routerRoot': 'src/app',
  unstable_transformProfile: 'hermes-stable',
});

function bundleUrl(html: string, page: URL, dir: string, workspace: string) {
  const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)];
  const [script] = scripts;
  if (scripts.length !== 1 || !script) return;
  const path = /^ src="(\/[^"\s]+)" defer$/.exec(script[1] ?? '')?.[1];
  if (!path) return;
  const bundle = new URL(path, page);
  if (bundle.origin !== page.origin || bundle.hash || !bundle.pathname.endsWith('.bundle')) return;
  const entry = decodeURIComponent(bundle.pathname.slice(0, -'.bundle'.length));
  if (![dir, workspace].some((root) => resolve(root, `.${entry}`) === resolve(dir, 'index.ts')))
    return;
  if (bundle.searchParams.size !== webQuery.size) return;
  if ([...webQuery].some(([key, value]) => bundle.searchParams.get(key) !== value)) return;
  return bundle;
}

/**
 * The served text with every loopback address's port taken out: a run's ports are its own (a
 * worktree's are new every time), and Metro writes them into the bundle (its links, and public
 * values such as the API's address).
 */
const portless = (bytes: Buffer) =>
  bytes.toString('utf8').replace(/(127\.0\.0\.1|localhost|\[::1\]):\d+/g, '$1:port');

/** An Expo bundle contains all its views. Bind the actual entry and document bytes as app inputs. */
export function metroInputs(dir: string, workspace: string, page: URL) {
  async function read() {
    const html = await servedBytes(page, 'html');
    if (!html) return;
    const bundle = bundleUrl(html.toString('utf8'), page, dir, workspace);
    if (!bundle) return;
    const js = await servedBytes(bundle, 'javascript');
    if (!js) return;
    return {
      path: bundle.pathname + bundle.search,
      html: sha256(html),
      js: sha256(js),
      code: sha256(JSON.stringify([portless(html), portless(js)])),
    };
  }
  let prepared: Awaited<ReturnType<typeof read>>;
  const safeRead = () => read().catch(() => undefined);
  return {
    async prepare() {
      prepared = await safeRead();
    },
    hash: () => prepared && sha256(JSON.stringify([prepared.path, prepared.code])),
    async same() {
      return !prepared || JSON.stringify(prepared) === JSON.stringify(await safeRead());
    },
    async covers(url: URL, kind: string, response?: Response) {
      if (!prepared) return false;
      if (kind === 'websocket') return !url.search && ['/hot', '/message'].includes(url.pathname);
      const hash =
        kind === 'document' && url.pathname === '/_scene'
          ? prepared.html
          : kind === 'script' && url.pathname + url.search === prepared.path
            ? prepared.js
            : undefined;
      return matchesBytes(hash, response);
    },
  };
}
