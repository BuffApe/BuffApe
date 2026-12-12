// @vitest-environment node
// `submitUnreviewed`: a set moves to review with no review item, for a caller that approves and
// publishes it at once; `submitSet` still opens one. Made-up content only.

import { defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { identityModule } from '../identity/manifest.ts';
import { inboxModule } from '../inbox/manifest.ts';
import rules from '../rules/manifest.ts';
import { owner } from '../testing.ts';
import { createItem } from './items.ts';
import { contentKinds } from './kinds.ts';
import content from './manifest.ts';
import { publishSet } from './publish.ts';
import { setRef } from './rows.ts';
import { addVersion, createSet, submitSet, submitUnreviewed } from './sets.ts';

const notes = defineModule({
  key: 'notes',
  description: 'Test-only: a plain kind.',
  contributes: [contentKinds.add({ note: { schema: z.object({ text: z.string() }) } })],
});

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({
    modules: [identityModule(), audit, inboxModule(), rules, content, notes],
    product: { buffcore: '0.8.0', features: [] },
  });
});
afterAll(async () => {
  await closeAuth(t.app);
  await t?.close();
});

async function filled(key: string) {
  const ctx = t.app.ctx({ actor: owner });
  const item = await createItem(ctx, { kind: 'note', key, locale: 'en', content: { text: key } });
  const set = await createSet(ctx, { kind: 'note', title: key });
  await addVersion(ctx, set.id, item.versions[0]?.id as string);
  return { ctx, set };
}

const reviewItems = async (setId: string) =>
  (
    await t.app.orm.em
      .fork()
      .execute<{ n: string }[]>(
        "select count(*) as n from inbox_items where kind = 'set_review' and ref = ?",
        [setRef(setId)],
      )
  )[0]?.n;

it('moves a set to review with no review item, and publishes it', async () => {
  const { ctx, set } = await filled('quiet');
  expect((await submitUnreviewed(ctx, set.id)).state).toBe('in_review');
  expect(Number(await reviewItems(set.id))).toBe(0);
  expect((await publishSet(ctx, set.id)).state).toBe('published');
  expect(Number(await reviewItems(set.id))).toBe(0);
});

it('leaves submitSet opening its review item', async () => {
  const { ctx, set } = await filled('reviewed');
  await submitSet(ctx, set.id);
  expect(Number(await reviewItems(set.id))).toBe(1);
});

it('refuses an empty set, as submitSet does', async () => {
  const ctx = t.app.ctx({ actor: owner });
  const set = await createSet(ctx, { kind: 'note', title: 'empty' });
  await expect(submitUnreviewed(ctx, set.id)).rejects.toMatchObject({ code: 'set_empty' });
});
