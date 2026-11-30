import type { ConsoleMessage, Page, Request, Response } from 'playwright-core';
import { type LoadContext, ownSurface } from './load-location.ts';
import { number, t } from './messages.ts';
import { errorBody, errorSource, IMPORT_LIMIT, moduleError } from './module-errors.ts';
import { SceneLoadError, SceneRenderError, SceneScriptError } from './scene-errors.ts';

function key(input: string) {
  try {
    const url = new URL(input);
    for (const cache of ['t', 'v']) url.searchParams.delete(cache);
    url.hash = '';
    return url.href;
  } catch {
    return input.split(/[?#]/)[0] ?? input;
  }
}
const sceneModule = (url: string) =>
  /\/prototype\/scenes\.[cm]?[jt]sx?$/.test(url.split('?')[0] ?? url);

/** Referrers are browser evidence of direct imports. Breadth first gives the shortest known chain. */
export class ModuleImports {
  private readonly edges = new Map<string, Set<string>>();

  add(from: string, to: string) {
    if (!from || this.edges.size >= 512) return;
    const targets = this.edges.get(key(from)) ?? new Set<string>();
    if (targets.size >= 64) return;
    targets.add(key(to));
    this.edges.set(key(from), targets);
  }

  chain(file: string): string[] {
    const queue = [...this.edges.keys()].filter(sceneModule);
    const parents = new Map<string, string | undefined>(queue.map((url) => [url, undefined]));
    for (const last of queue) {
      if (last === key(file)) {
        const path = [last];
        for (let parent = parents.get(last); parent; parent = parents.get(parent))
          path.unshift(parent);
        return path.length <= IMPORT_LIMIT ? path : [];
      }
      for (const next of this.edges.get(last) ?? []) {
        if (parents.has(next)) continue;
        parents.set(next, last);
        queue.push(next);
      }
    }
    return [];
  }
}

async function failedResponse(
  received: Response,
  imports: ModuleImports,
  signal: AbortSignal,
  context: LoadContext,
) {
  const url = received.url();
  const fallback = t('prototype.moduleHttpError', { status: number(received.status()) });
  const body = await errorBody(url, signal, context).catch(() => '');
  if (!ownSurface(context, url))
    return new SceneLoadError({ file: url, imports: [], error: fallback });
  const failure = moduleError(body, url, fallback, context);
  // Browser edges describe Vite imports; Metro supplies its stack in the body.
  const chain = imports.chain(url);
  if (chain.length) failure.imports = chain;
  return new SceneLoadError(failure);
}

/** Observe loading without fetching anything on the passing path. Own all listeners and failed reads. */
export function watchSceneLoad(
  page: Page,
  fail: (error: Error) => void,
  context: LoadContext = {},
) {
  const imports = new ModuleImports();
  const stop = new AbortController();
  let reading: Promise<void> | undefined;
  const request = (sent: Request) => {
    if (sent.resourceType() === 'script') imports.add(sent.headers().referer ?? '', sent.url());
  };
  const response = (received: Response) => {
    if (reading || received.status() < 400) return;
    if (!['script', 'document'].includes(received.request().resourceType())) return;
    reading = failedResponse(received, imports, stop.signal, context).then((error) => {
      if (!stop.signal.aborted) fail(error);
    });
  };
  const onError = (error: Error) => {
    if (reading) return;
    const file = errorSource(error);
    fail(file ? new SceneScriptError(file, error.message) : new SceneRenderError(error.message));
  };
  const onConsole = (message: ConsoleMessage) => {
    if (message.type() !== 'error' || reading) return;
    fail(new SceneRenderError(message.text()));
  };
  page.on('request', request);
  page.on('response', response);
  page.on('pageerror', onError);
  page.on('console', onConsole);
  return {
    async settle() {
      await reading;
    },
    close() {
      stop.abort();
      page.off('request', request);
      page.off('response', response);
      page.off('pageerror', onError);
      page.off('console', onConsole);
    },
  };
}
