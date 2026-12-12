import { runSeeds } from '@buffcore/db';
import { defineModule } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import inbox from '../inbox/manifest.ts';
import {
  CONTENT_SQL,
  countItems,
  countVersions,
  deleteItem,
  findItem,
  findItemOrFail,
  findVersion,
  findVersionOrFail,
  lockItem,
  lockVersions,
  setSourceItem,
} from './index.ts';
import { contentKinds } from './kinds.ts';
import content from './manifest.ts';

/** Test-only: a module that declares the `tip` kind. */
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  contributes: [contentKinds.add({ tip: { schema: z.object({ text: z.string().min(1) }) } })],
});
const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });

describe("content's rows for a package that keeps records on content items", () => {
  let t: TestApp;
  const newItem = async (key: string, locale = 'en') => {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/content/items',
      headers: owner,
      payload: { kind: 'tip', key, locale, content: { text: key } },
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as { id: string; draftVersionId: string };
  };

  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit, inbox, content, testing] });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('reads items and versions, one, counted, or the not-found error', async () => {
    const made = await newItem('rows-read');
    const em = t.app.orm.em.fork();
    expect((await findItem(em, { id: made.id }, { fields: ['kind'] }))?.kind).toBe('tip');
    expect((await findItemOrFail(em, { id: made.id })).key).toBe('rows-read');
    const newest = await findVersion(em, { itemId: made.id }, { orderBy: { versionNo: 'desc' } });
    expect(newest?.id).toBe(made.draftVersionId);
    expect((await findVersionOrFail(em, { id: made.draftVersionId })).versionNo).toBe(1);
    expect(await countItems(em, { kind: 'tip', key: 'rows-read' })).toBe(1);
    expect(await countVersions(em, { itemId: made.id, publishedAt: { $ne: null } })).toBe(0);
    await expect(findItemOrFail(em, { key: 'none' })).rejects.toThrow();
    await expect(findVersionOrFail(em, { itemId: made.id, versionNo: 9 })).rejects.toThrow();
  });

  it("offers items' and versions' columns to another package's SQL", async () => {
    const made = await newItem('rows-sql');
    const [row] = await t.app.orm.em.fork().execute<Record<string, unknown>[]>(
      `select i.draft_version_id, i.source_item_id, v.state, v.published_at, v.content
       from ${CONTENT_SQL.items} i join ${CONTENT_SQL.versions} v on v.id = i.draft_version_id
       where i.id = ?`,
      [made.id],
    );
    expect(row).toEqual({
      draft_version_id: made.draftVersionId,
      source_item_id: null,
      state: 'draft',
      published_at: null,
      content: { text: 'rows-sql' },
    });
  });

  it('links a translation, and deletes an item with its versions, unlinking its translations', async () => {
    const source = await newItem('rows-delete');
    const variant = await newItem('rows-delete', 'es');
    await t.app.orm.em.fork().transactional(async (em) => {
      await setSourceItem(em, variant.id, source.id);
    });
    const em = t.app.orm.em.fork();
    expect((await findItemOrFail(em, { id: variant.id })).sourceItemId).toBe(source.id);
    await t.app.orm.em.fork().transactional(async (tx) => {
      expect((await lockItem(tx, source.id)).id).toBe(source.id);
      await lockVersions(tx);
      await deleteItem(tx, source.id);
    });
    const after = t.app.orm.em.fork();
    expect(await findItem(after, { id: source.id })).toBeNull();
    expect(await countVersions(after, { itemId: source.id })).toBe(0);
    expect((await findItemOrFail(after, { id: variant.id })).sourceItemId).toBeNull();
  });

  it('refuses to delete an item while one of its drafts is in an open set, and deletes it once published', async () => {
    const made = await newItem('rows-in-set');
    const admin = async (url: string, payload?: object) => {
      const res = await t.server.inject({
        method: 'POST',
        url: `/v1/admin/content${url}`,
        headers: owner,
        ...(payload ? { payload } : {}),
      });
      expect(res.statusCode, res.body).toBe(200);
      return res.json() as { id: string };
    };
    const set = await admin('/sets', { kind: 'tips', title: 'Open' });
    await admin(`/sets/${set.id}/versions`, { versionId: made.draftVersionId });
    const remove = () =>
      t.app.orm.em.fork().transactional(async (tx) => {
        await lockItem(tx, made.id);
        await deleteItem(tx, made.id);
      });
    // Drafting, then in review: the set is open, so the item stays.
    await expect(remove()).rejects.toMatchObject({ code: 'item_in_set', status: 409 });
    await admin(`/sets/${set.id}/submit`);
    await expect(remove()).rejects.toMatchObject({ code: 'item_in_set' });
    expect(await findItem(t.app.orm.em.fork(), { id: made.id })).not.toBeNull();
    // Published, the set is closed: the item and its versions go.
    await admin(`/sets/${set.id}/publish`);
    await remove();
    expect(await countVersions(t.app.orm.em.fork(), { itemId: made.id })).toBe(0);
  });
});
