// Test-only: the product's own module, `extras`, at three releases of its one block, a pull quote
// (the `ape-content-block` skill's way): release 1 saves `{ text }`; release 2 renames it to
// `{ quote, by }` with an upgrade from version 1; a broken release 2 has an upgrade whose result
// its own schema refuses (it forgot `by`). And another release of a test app: a new API instance on
// the same database and Redis, with its own code and `APE_RELEASE`, as a deploy starts one.

import type { ProductConfig } from '@buffcore/config';
import { closeAuth } from '@buffcore/modules/identity';
import {
  type App,
  createApp,
  createServer,
  defineModule,
  type ModuleManifest,
} from '@buffcore/server';
import type { TestApp } from '@buffcore/server/testing';
import { trackTestRedis } from '@buffcore/server/testing';
import { z } from 'zod';
import { addBlocks } from '../../blocks/registry.ts';
import { blockRenderers } from '../../render/blocks.ts';
import { html } from '../../render/html.ts';
import { renderSources } from '../../render/sources.ts';

export const QUOTE = 'extras.pullquote';

const v1 = z.object({ text: z.string().min(1).max(500) }).strict();
const v2 = z.object({ quote: z.string().min(1).max(500), by: z.string().max(80) }).strict();

/** Pages drawn by this process: the probe's `menus` is asked once per render. */
export const drawn = { count: 0 };

const probe = renderSources.add({
  probe: {
    menus: async () => {
      drawn.count += 1;
      return {};
    },
  },
});

const extras = (contributes: ModuleManifest['contributes']) =>
  defineModule({
    key: 'extras',
    description: "Test-only: the product's own block, and a probe counting renders.",
    contributes: [...(contributes ?? []), probe],
  });

export const release1 = extras([
  addBlocks({ type: QUOTE, version: 1, settings: v1 }),
  blockRenderers.add({
    [QUOTE]: {
      type: QUOTE,
      version: 1,
      render: (s: z.infer<typeof v1>) => html`<blockquote class="ex-q">${s.text}</blockquote>`,
    },
  }),
]);

const quoteV2 = blockRenderers.add({
  [QUOTE]: {
    type: QUOTE,
    version: 2,
    render: (s: z.infer<typeof v2>) =>
      html`<blockquote class="ex-q">${s.quote}${s.by ? html`<cite>${s.by}</cite>` : ''}</blockquote>`,
  },
});

export const release2 = extras([
  addBlocks({
    type: QUOTE,
    version: 2,
    settings: v2,
    upgrades: { 1: (old) => ({ quote: (old as { text: string }).text, by: '' }) },
  }),
  quoteV2,
]);

export const broken2 = extras([
  addBlocks({
    type: QUOTE,
    version: 2,
    settings: v2,
    upgrades: { 1: (old) => ({ quote: (old as { text: string }).text }) },
  }),
  quoteV2,
]);

/** Another release on `first`'s database and Redis: `product` and `modules` are its code. */
export async function nextRelease(
  first: TestApp,
  product: ProductConfig,
  modules: readonly ModuleManifest[],
  release: string,
): Promise<TestApp> {
  const { env, http, keyPrefix } = first.app;
  const app: App = await createApp({
    product,
    env: { ...env, APE_RELEASE: release },
    modules,
    http,
    keyPrefix,
  });
  trackTestRedis(app.redis, keyPrefix, first.app.redis);
  const server = await createServer(app);
  await server.ready();
  return {
    app,
    server,
    async close() {
      await server.close();
      await closeAuth(app);
      await app.close();
    },
  };
}
