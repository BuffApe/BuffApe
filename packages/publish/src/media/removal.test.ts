// @vitest-environment node
// Removing media never deletes a file still in use: a block this release can't read and a kind it
// doesn't register still count; a file an earlier version holds stays until retention finds none
// does. Content media are the product's: the start refuses them otherwise, and retention deletes
// one never added to the library after a day.

import type { SavedBlock } from '@buffcore/contracts/content';
import { uuidv7 } from '@buffcore/db';
import { ContentVersion } from '@buffcore/modules/content';
import { owner, type TestApp } from '@buffcore/modules/testing';
import { enqueue } from '@buffcore/server';
import { drainJobs } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRecord, publishRecord, updateRecord } from '../records/index.ts';
import { addMedia, FORGET_MEDIA_JOB, forgetGoneMedia, listMedia, removeMedia } from './index.ts';
import { createApp, makeUpload } from './testing.ts';

const image = (uploadId: string): SavedBlock => ({
  type: 'image',
  version: 1,
  settings: { uploadId, alt: 'Here' },
});

describe('removing media', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createApp();
  });
  afterAll(() => t?.close());

  const fresh = () => t.app.ctx({ actor: owner });
  const em = () => t.app.orm.em.fork();
  const refusal = async (p: Promise<unknown>) => {
    const error = (await p.then(
      () => null,
      (e: unknown) => e,
    )) as { code: string; details?: Record<string, unknown> } | null;
    expect(error, 'expected a refusal').not.toBeNull();
    return error as { code: string; details?: Record<string, unknown> };
  };
  const uploadLeft = async (id: string) =>
    (
      await em().execute<{ n: number }[]>('select count(*)::int as n from uploads where id = ?', [
        id,
      ])
    )[0]?.n;
  /** Run the jobs: publish's deletion; uploads' file job after it needs a bucket, not made here. */
  const drain = () => drainJobs(t.app).catch(() => undefined);
  const retain = async () => {
    await forgetGoneMedia(t.app.ctx());
    await drain();
  };
  /** A doc whose draft's stored body is `body`, as another release might have written it. */
  const stored = async (path: string, body: unknown[]) => {
    const made = await createRecord(fresh(), {
      kind: 'doc',
      locale: 'en',
      content: { title: path, path, fields: {}, body: [] },
    });
    await em().nativeUpdate(
      ContentVersion,
      { id: made.versionId },
      { content: { title: path, path, fields: {}, body } },
    );
    return made;
  };

  it('counts blocks this release can’t read, and kinds it doesn’t register, as uses', async () => {
    const newer = await makeUpload(t);
    const unknown = await makeUpload(t);
    const legacy = await makeUpload(t);
    for (const id of [newer, unknown, legacy]) await addMedia(fresh(), { uploadId: id, alt: 'x' });
    await stored('/docs/r-newer', [{ type: 'gallery', version: 9, settings: { cover: newer } }]);
    await stored('/docs/r-unknown', [
      { type: 'retired', version: 1, settings: { picture: unknown.toUpperCase() } },
    ]);
    const item = uuidv7();
    const version = uuidv7();
    await em().execute(
      `insert into content_items (id, kind, key, locale, draft_version_id) values (?, 'legacy', 'old', 'en', ?)`,
      [item, version],
    );
    await em().execute(
      `insert into content_versions (id, item_id, version_no, state, content, created_by, created_at)
       values (?, ?, 1, 'draft', ?, 'system', now())`,
      [version, item, JSON.stringify({ hero: legacy })],
    );
    // The library shows none of these uses (it reads blocks); removal still refuses each.
    expect((await listMedia(fresh(), { uploadId: newer }))[0]?.usedBy.count).toBe(0);
    for (const id of [newer, unknown, legacy]) {
      expect(await refusal(removeMedia(fresh(), id))).toMatchObject({ code: 'media_in_use' });
    }
    const named = await refusal(removeMedia(fresh(), legacy.toUpperCase()));
    expect(named.details).toEqual({
      records: [{ itemId: item, kind: 'legacy', locale: 'en', title: null, path: null }],
    });
    expect(await uploadLeft(legacy)).toBe(1);
  });

  it('keeps a file an earlier version holds until retention finds no version does', async () => {
    const up = await makeUpload(t);
    await addMedia(fresh(), { uploadId: up, alt: 'Old' });
    const made = await createRecord(fresh(), {
      kind: 'doc',
      locale: 'en',
      content: { title: 'Old', path: '/docs/r-old', fields: {}, body: [image(up)] },
    });
    await publishRecord(fresh(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
    });
    const next = await updateRecord(fresh(), made.itemId, {
      content: { body: [] },
      baseVersionId: null,
      revision: null,
    });
    await publishRecord(fresh(), made.itemId, {
      versionId: next.versionId,
      revision: next.revision as string,
    });

    await removeMedia(fresh(), up);
    await drain();
    expect(await listMedia(fresh(), { uploadId: up })).toEqual([]);
    expect(await uploadLeft(up)).toBe(1);
    await em().execute(`update uploads set created_at = now() - interval '2 days' where id = ?`, [
      up,
    ]);
    await retain();
    expect(await uploadLeft(up)).toBe(1);

    // The earlier version gone (its record deleted), nothing holds the file.
    await em().nativeDelete(ContentVersion, { id: made.versionId });
    await retain();
    expect(await uploadLeft(up)).toBe(0);
  });

  it('deletes at retention a content medium never added to the library, after a day', async () => {
    const stale = await makeUpload(t, { age: '2 days' });
    const fresh1 = await makeUpload(t);
    const held = await makeUpload(t, { age: '2 days' });
    const added = await makeUpload(t, { age: '2 days' });
    const photo = await makeUpload(t, { kind: 'photo', age: '2 days' });
    await stored('/docs/r-held', [image(held)]);
    await addMedia(fresh(), { uploadId: added, alt: 'Kept' });
    await retain();
    expect(await uploadLeft(stale)).toBe(0);
    for (const id of [fresh1, held, added, photo]) expect(await uploadLeft(id)).toBe(1);
  });

  it('waits in its job for an addMedia under way, and leaves no library row on a deleted upload', async () => {
    const up = await makeUpload(t, { age: '2 days' });
    let draining: Promise<unknown> = Promise.resolve();
    await t.app.orm.em.fork().transactional(async (tx) => {
      await addMedia({ ...fresh(), em: tx }, { uploadId: up, alt: 'Racing' });
      // The job runs while the addition is still open: it must wait for it, then see its row.
      await enqueue(t.app.ctx(), FORGET_MEDIA_JOB, { uploadId: up });
      draining = drain();
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    await draining;
    const orphans = await em().execute<{ n: number }[]>(
      `select count(*)::int as n from publish_media m
       where not exists (select 1 from uploads u where u.id = m.upload_id)`,
    );
    expect(orphans).toEqual([{ n: 0 }]);
    expect(await uploadLeft(up)).toBe(1);
    expect((await listMedia(fresh(), { uploadId: up }))[0]?.alt).toBe('Racing');
  });

  it('deletes in its job only what nothing keeps, and only within publish’s grant', async () => {
    const run = async (uploadId: string) => {
      await enqueue(t.app.ctx(), FORGET_MEDIA_JOB, { uploadId });
      return drainJobs(t.app);
    };
    const inLibrary = await makeUpload(t);
    await addMedia(fresh(), { uploadId: inLibrary, alt: 'x' });
    const held = await makeUpload(t);
    await stored('/docs/r-job', [image(held)]);
    await run(inLibrary);
    await run(held);
    expect([await uploadLeft(inLibrary), await uploadLeft(held)]).toEqual([1, 1]);
    // An upload of a kind publish isn't granted: refused, and the job fails.
    const photo = await makeUpload(t, { kind: 'photo' });
    await expect(run(photo)).rejects.toThrow();
    expect(await uploadLeft(photo)).toBe(1);
  });
});

describe('adding media while a deletion holds the upload', () => {
  it('waits for it, then refuses the upload it deleted', async () => {
    const t = await createApp();
    try {
      const up = await makeUpload(t);
      let settled = false;
      let adding: Promise<unknown> = Promise.resolve();
      await t.app.orm.em.fork().transactional(async (em) => {
        await em.execute('select id from uploads where id = ? for update', [up]);
        adding = addMedia(t.app.ctx({ actor: owner }), { uploadId: up, alt: 'x' }).finally(() => {
          settled = true;
        });
        adding.catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(settled).toBe(false);
        await em.execute('delete from uploads where id = ?', [up]);
      });
      await expect(adding).rejects.toMatchObject({ code: 'not_media' });
    } finally {
      await t.close();
    }
  });
});

describe('the content_media kind', () => {
  it('stops the start unless the product owns it and keeps it until removed', async () => {
    await expect(createApp({ keepDays: 30 })).rejects.toThrow(
      'Upload kind "content_media" must be kept for keepDays: null, as publish.media needs',
    );
    await expect(createApp({ owner: undefined, roles: undefined })).rejects.toThrow(
      'must be owned by the product',
    );
  });
});
