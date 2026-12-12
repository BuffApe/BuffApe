// @vitest-environment node
// Records on content: paths unique per language across kinds, a moved path leaving a redirect,
// each status, and fields checked, the kind's own and one a product added, through any door.

import { actAs, type TestApp } from '@buffcore/modules/testing';
import type { Ctx } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createRecord,
  getRecord,
  publishRecord,
  redirectAt,
  unpublishRecord,
  updateRecord,
} from './index.ts';
import { scheduleRecord } from './schedule.ts';
import { createApp, doc, owner } from './test-app.ts';

describe('records', () => {
  let t: TestApp;
  let ctx: Ctx;
  beforeAll(async () => {
    t = await createApp();
    ctx = t.app.ctx({ actor: owner });
  });
  afterAll(() => t?.close());

  const fresh = () => t.app.ctx({ actor: owner });
  const refusal = async (p: Promise<unknown>) => {
    const error = (await p.then(
      () => null,
      (e: unknown) => e,
    )) as { code: string; details?: Record<string, unknown> } | null;
    expect(error, 'expected a refusal').not.toBeNull();
    return error as { code: string; details?: Record<string, unknown> };
  };

  it('creates a draft with its path, key and status', async () => {
    const made = await createRecord(fresh(), doc('/docs/install'));
    expect(made).toMatchObject({
      kind: 'doc',
      key: 'docs.install',
      locale: 'en',
      status: 'draft',
      path: '/docs/install',
      liveVersionId: null,
      publishAt: null,
      versionNo: 1,
      content: { title: 'Title of /docs/install', fields: {} },
    });
  });

  it('keeps a path unique per language across kinds, naming the path taken', async () => {
    await createRecord(fresh(), doc('/docs/unique'));
    const taken = await refusal(createRecord(fresh(), doc('/docs/unique', {}, 'page')));
    expect(taken).toMatchObject({ code: 'path_taken', details: { path: '/docs/unique' } });
    // Another language may use it; nothing was left behind by the refused one.
    expect((await createRecord(fresh(), doc('/docs/unique', {}, 'doc', 'es'))).path).toBe(
      '/docs/unique',
    );
    const rows = await t.app.orm.em
      .fork()
      .execute("select count(*)::int as n from content_items where key = 'docs.unique'");
    expect(rows).toEqual([{ n: 2 }]);
    // A draft can't move onto a path another record holds either.
    const other = await createRecord(fresh(), doc('/docs/other'));
    const moved = await refusal(
      updateRecord(fresh(), other.itemId, {
        content: { path: '/docs/unique' },
        baseVersionId: other.versionId,
        revision: other.revision,
      }),
    );
    expect(moved).toMatchObject({ code: 'path_taken', details: { path: '/docs/unique' } });
  });

  it('refuses a path outside the kind’s prefix, and a kind that is not a record kind', async () => {
    const outside = await refusal(createRecord(fresh(), doc('/pricing')));
    expect(outside).toMatchObject({ code: 'validation_failed' });
    expect(JSON.stringify(outside.details)).toContain('body/content/path');
    const tip = await refusal(createRecord(fresh(), doc('/x', {}, 'navigation')));
    expect(tip.code).toBe('kind_unknown');
  });

  it('works out each status: draft, scheduled, published, unpublished', async () => {
    const made = await createRecord(fresh(), doc('/docs/status'));
    expect(made.status).toBe('draft');
    const later = new Date(Date.now() + 3_600_000).toISOString();
    const scheduled = await scheduleRecord(fresh(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
      publishAt: later,
    });
    expect(scheduled).toMatchObject({ status: 'scheduled', publishAt: later });
    const live = await publishRecord(fresh(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
    });
    expect(live).toMatchObject({ status: 'published', publishAt: null, draftVersionId: null });
    expect(live.publishedAt).not.toBeNull();
    // A newer draft doesn't change it: the record is live.
    const edited = await updateRecord(fresh(), made.itemId, {
      content: { title: 'Better' },
      baseVersionId: null,
      revision: null,
    });
    expect(edited).toMatchObject({
      status: 'published',
      versionNo: 2,
      content: { title: 'Better', path: '/docs/status' },
    });
    const down = await unpublishRecord(fresh(), made.itemId);
    expect(down).toMatchObject({ status: 'unpublished', liveVersionId: null, publishedAt: null });
    // Taken down with no draft, its path is free; publishing again needs a draft.
    const plain = await createRecord(fresh(), doc('/docs/gone'));
    await publishRecord(fresh(), plain.itemId, {
      versionId: plain.versionId,
      revision: plain.revision as string,
    });
    expect((await unpublishRecord(fresh(), plain.itemId)).status).toBe('unpublished');
    expect(
      (
        await refusal(
          publishRecord(fresh(), plain.itemId, {
            versionId: plain.versionId,
            revision: plain.revision as string,
          }),
        )
      ).code,
    ).toBe('no_draft');
    expect((await refusal(unpublishRecord(fresh(), plain.itemId))).code).toBe('not_live');
    expect((await createRecord(fresh(), doc('/docs/gone', {}, 'page'))).status).toBe('draft');
    const back = await updateRecord(fresh(), plain.itemId, {
      content: { path: '/docs/gone-again' },
      baseVersionId: null,
      revision: null,
    });
    expect(back).toMatchObject({
      status: 'unpublished',
      content: { title: 'Title of /docs/gone' },
    });
  });

  it('leaves a permanent redirect when a publish moves a record', async () => {
    const first = await createRecord(fresh(), doc('/docs/old'));
    await publishRecord(fresh(), first.itemId, {
      versionId: first.versionId,
      revision: first.revision as string,
    });
    const draft = await updateRecord(fresh(), first.itemId, {
      content: { path: '/docs/new' },
      baseVersionId: null,
      revision: null,
    });
    // The live path and the draft's are both held until the move publishes.
    expect((await refusal(createRecord(fresh(), doc('/docs/old', {}, 'page')))).code).toBe(
      'path_taken',
    );
    expect((await refusal(createRecord(fresh(), doc('/docs/new', {}, 'page')))).code).toBe(
      'path_taken',
    );
    expect(await redirectAt(t.app.orm.em.fork(), 'en', '/docs/old')).toBeNull();
    const moved = await publishRecord(fresh(), first.itemId, {
      versionId: draft.versionId,
      revision: draft.revision as string,
    });
    expect(moved).toMatchObject({ path: '/docs/new', key: 'docs.old', status: 'published' });
    expect(await redirectAt(t.app.orm.em.fork(), 'en', '/docs/old')).toBe(first.itemId);
    // The old path is free again. A draft taking it leaves the redirect answering until the
    // draft publishes; its key stays unique.
    const taker = await createRecord(fresh(), doc('/docs/old'));
    expect(taker.key).toMatch(/^docs\.old-[0-9a-f]{8}$/);
    expect(await redirectAt(t.app.orm.em.fork(), 'en', '/docs/old')).toBe(first.itemId);
    await publishRecord(fresh(), taker.itemId, {
      versionId: taker.versionId,
      revision: taker.revision as string,
    });
    expect(await redirectAt(t.app.orm.em.fork(), 'en', '/docs/old')).toBeNull();
  });

  it('refuses a stale draft', async () => {
    const made = await createRecord(fresh(), doc('/docs/stale'));
    const stale = await refusal(
      updateRecord(fresh(), made.itemId, {
        content: { title: 'x' },
        baseVersionId: null,
        revision: null,
      }),
    );
    expect(stale.code).toBe('draft_stale');
    expect(
      (
        await refusal(
          publishRecord(fresh(), made.itemId, {
            versionId: made.itemId,
            revision: '00000000000000000000000000000000',
          }),
        )
      ).code,
    ).toBe('draft_stale');
  });

  it('refuses a bad field, naming its path', async () => {
    const bad = await refusal(
      createRecord(fresh(), doc('/docs/bad', { fields: { order: 'first' } })),
    );
    expect(bad.code).toBe('validation_failed');
    expect(bad.details?.issues).toEqual([
      expect.objectContaining({ path: 'body/content/fields/order' }),
    ]);
    const unknown = await refusal(
      createRecord(fresh(), doc('/docs/bad', { fields: { colour: 'red' } })),
    );
    expect(unknown.code).toBe('validation_failed');
    expect(JSON.stringify(unknown.details)).toContain('body/content/fields');
  });

  it('checks a field the product added to a kind it doesn’t own', async () => {
    const bad = await refusal(
      createRecord(fresh(), doc('/docs/added', { fields: { reading_time: 0 } })),
    );
    expect(bad.details?.issues).toEqual([
      expect.objectContaining({ path: 'body/content/fields/reading_time' }),
    ]);
    const made = await createRecord(
      fresh(),
      doc('/docs/added', { fields: { order: 2, reading_time: 4 } }),
    );
    expect(made.content.fields).toEqual({ order: 2, reading_time: 4 });
    // The field isn't on the other kind.
    const page = await refusal(
      createRecord(fresh(), doc('/added', { fields: { reading_time: 4 } }, 'page')),
    );
    expect(page.code).toBe('validation_failed');
  });

  it('refuses record kinds at content’s own doors, naming the action to use', async () => {
    const made = await createRecord(fresh(), doc('/docs/doors'));
    const inject = (method: 'POST' | 'PUT', url: string, payload: object) =>
      t.server.inject({ method, url: `/v1/admin/content${url}`, headers: actAs(owner), payload });
    const created = await inject('POST', '/items', {
      kind: 'doc',
      key: 'docs.doors-api',
      locale: 'en',
      content: { title: 'T', path: '/docs/doors', fields: {}, body: [] },
    });
    expect(created.statusCode).toBe(409);
    expect(created.json()).toMatchObject({
      code: 'kind_guarded',
      details: { action: 'publish.create_record' },
    });
    const saved = await inject('PUT', `/items/${made.itemId}/draft`, {
      content: { title: 'T', path: '/docs/elsewhere', fields: {}, body: [] },
    });
    expect(saved.json()).toMatchObject({ details: { action: 'publish.update_record' } });
    // Nothing changed: the record still holds its path, and no other item was made.
    expect((await getRecord(t.app, t.app.orm.em.fork(), made.itemId)).content.path).toBe(
      '/docs/doors',
    );
  });

  it('frees the path a draft moves away from', async () => {
    const made = await createRecord(fresh(), doc('/docs/first'));
    await updateRecord(fresh(), made.itemId, {
      content: { path: '/docs/second' },
      baseVersionId: made.versionId,
      revision: made.revision,
    });
    expect((await createRecord(fresh(), doc('/docs/first', {}, 'page'))).status).toBe('draft');
    const paths = await t.app.orm.em
      .fork()
      .execute('select path from publish_paths where item_id = ?', [made.itemId]);
    expect(paths).toEqual([{ path: '/docs/second' }]);
  });

  it('reads a record by ID', async () => {
    const made = await createRecord(ctx, doc('/docs/read'));
    expect((await getRecord(t.app, t.app.orm.em.fork(), made.itemId)).path).toBe('/docs/read');
  });
});
