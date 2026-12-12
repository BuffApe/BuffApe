// @vitest-environment node
// A kind's `read` hook: content's generic reads (the published read and a version's read) give a
// stored version as the kind reads it now, and nothing is written. Its `shown` hook: the published
// read answers nothing for a live version the kind doesn't show now. Made-up content only.

import { type App, defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { identityModule } from '../identity/manifest.ts';
import { inboxModule } from '../inbox/manifest.ts';
import rules from '../rules/manifest.ts';
import { actAs, member, owner } from '../testing.ts';
import { createItem } from './items.ts';
import { contentKinds, readContent } from './kinds.ts';
import content from './manifest.ts';
import { publishSet } from './publish.ts';
import { addVersion, createSet, submitSet } from './sets.ts';

const shouting = defineModule({
  key: 'shouting',
  description: 'Test-only: a kind read in capitals, and one read as stored.',
  contributes: [
    contentKinds.add({
      shout: {
        schema: z.object({ text: z.string() }),
        read: (_app: App, c: Record<string, unknown>) => ({ text: String(c.text).toUpperCase() }),
      },
      plain: { schema: z.object({ text: z.string() }) },
      windowed: {
        schema: z.object({ text: z.string() }),
        shown: (_app: App, c: Record<string, unknown>) => c.text !== 'later',
      },
    }),
  ],
});

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({
    modules: [identityModule(), audit, inboxModule(), rules, content, shouting],
    product: { buffcore: '0.8.0', features: [] },
  });
});
afterAll(async () => {
  await closeAuth(t.app);
  await t?.close();
});

async function published(kind: string, key: string, text = 'quiet') {
  const ctx = t.app.ctx({ actor: owner });
  const item = await createItem(ctx, { kind, key, locale: 'en', content: { text } });
  const set = await createSet(ctx, { kind, title: key });
  const versionId = item.versions[0]?.id as string;
  await addVersion(ctx, set.id, versionId);
  await submitSet(ctx, set.id);
  await publishSet(ctx, set.id);
  return { itemId: item.id, versionId };
}

const get = (url: string, actor = owner) =>
  t.server.inject({ method: 'GET', url, headers: actAs(actor) });

it('applies the hook in the published read and a version’s read, writing nothing', async () => {
  const { itemId, versionId } = await published('shout', 'hello');
  expect((await get('/v1/content/shout/hello', member)).json().content).toEqual({ text: 'QUIET' });
  const version = await get(`/v1/admin/content/items/${itemId}/versions/${versionId}`);
  expect(version.json().content).toEqual({ text: 'QUIET' });
  const [row] = await t.app.orm.em
    .fork()
    .execute<{ content: unknown }[]>('select content from content_versions where id = ?', [
      versionId,
    ]);
  expect(row?.content).toEqual({ text: 'quiet' });
});

it('reads a kind without a hook as stored', async () => {
  await published('plain', 'hello');
  expect((await get('/v1/content/plain/hello', member)).json().content).toEqual({ text: 'quiet' });
  expect(readContent(t.app, 'unknown', { text: 'as is' })).toEqual({ text: 'as is' });
});

it('answers nothing for a live version its kind doesn’t show now, as if none were published', async () => {
  await published('windowed', 'now');
  await published('windowed', 'soon', 'later');
  expect((await get('/v1/content/windowed/now', member)).json().content).toEqual({ text: 'quiet' });
  expect((await get('/v1/content/windowed/soon', member)).statusCode).toBe(404);
});

it('reads the next language when a translation isn’t shown now', async () => {
  const ctx = t.app.ctx({ actor: owner });
  await published('windowed', 'both');
  const es = await createItem(ctx, {
    kind: 'windowed',
    key: 'both',
    locale: 'es',
    content: { text: 'later' },
  });
  const set = await createSet(ctx, { kind: 'windowed', title: 'both es' });
  await addVersion(ctx, set.id, es.versions[0]?.id as string);
  await submitSet(ctx, set.id);
  await publishSet(ctx, set.id);
  const res = await t.server.inject({
    method: 'GET',
    url: '/v1/content/windowed/both',
    headers: { ...actAs(member), 'accept-language': 'es' },
  });
  expect([res.json().locale, res.json().content]).toEqual(['en', { text: 'quiet' }]);
});
