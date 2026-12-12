// @vitest-environment node
// The media library (CT12): an upload added with alt text, listed with where it is used (core
// image blocks and a block's declared upload fields, in drafts and live versions), the missing-alt
// list, removal refused while in use, and library rows gone with their uploads.

import type { SavedBlock } from '@buffcore/contracts/content';
import { onRetention, RETENTION_DEFAULTS } from '@buffcore/modules/privacy';
import { owner, type TestApp } from '@buffcore/modules/testing';
import { drainJobs } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRecord, publishRecord, updateRecord } from '../records/index.ts';
import { createApp as recordsApp } from '../records/test-app.ts';
import {
  addMedia,
  forgetGoneMedia,
  listMedia,
  listMissingAlt,
  removeMedia,
  setAltText,
  uploadIdsIn,
  valuesAt,
} from './index.ts';
import { createApp, gallery, makeUpload } from './testing.ts';

const image = (uploadId: string): SavedBlock => ({
  type: 'image',
  version: 1,
  settings: { uploadId, alt: 'Here' },
});

describe('media library', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createApp();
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
  const doc = (path: string, body: SavedBlock[]) =>
    createRecord(fresh(), {
      kind: 'doc',
      locale: 'en',
      content: { title: path, path, fields: {}, body },
    });

  it('adds an upload with alt text and shows where it is used, in drafts and live versions', async () => {
    const up = await makeUpload(t, { bytes: 2048 });
    const added = await addMedia(fresh(), { uploadId: up, alt: ' A chart ', title: 'Chart' });
    expect(added).toMatchObject({
      uploadId: up,
      alt: 'A chart',
      title: 'Chart',
      type: 'image/png',
      status: 'ready',
      decorative: false,
      size: 2048,
      usedBy: { count: 0, records: [] },
    });
    // Live in one record, only in the draft of a second, in a gallery's list in a third.
    const live = await doc('/docs/m-live', [image(up)]);
    await publishRecord(fresh(), live.itemId, {
      versionId: live.versionId,
      revision: live.revision as string,
    });
    const both = await doc('/docs/m-both', [image(up)]);
    await publishRecord(fresh(), both.itemId, {
      versionId: both.versionId,
      revision: both.revision as string,
    });
    await updateRecord(fresh(), both.itemId, {
      content: { title: 'Both, edited', body: [image(up)] },
      baseVersionId: null,
      revision: null,
    });
    const drafted = await doc('/docs/m-draft', [
      {
        type: 'gallery',
        version: 1,
        settings: {
          items: [{ uploadId: up }, { uploadId: '0190a8a0-0000-7000-8000-0000000000aa' }],
        },
      },
    ]);
    // A record that used it only in an earlier version doesn't count.
    const before = await doc('/docs/m-before', [image(up)]);
    await publishRecord(fresh(), before.itemId, {
      versionId: before.versionId,
      revision: before.revision as string,
    });
    const emptied = await updateRecord(fresh(), before.itemId, {
      content: { body: [] },
      baseVersionId: null,
      revision: null,
    });
    await publishRecord(fresh(), before.itemId, {
      versionId: emptied.versionId,
      revision: emptied.revision as string,
    });

    const [item] = await listMedia(fresh(), { uploadId: up });
    expect(item?.usedBy.count).toBe(3);
    const byPath = Object.fromEntries(
      (item?.usedBy.records ?? []).map((r) => [r.path, [r.title, r.versions]]),
    );
    expect(byPath).toEqual({
      '/docs/m-live': ['/docs/m-live', ['live']],
      '/docs/m-both': ['Both, edited', ['draft', 'live']],
      '/docs/m-draft': ['/docs/m-draft', ['draft']],
    });
    expect(item?.usedBy.records.find((r) => r.itemId === drafted.itemId)).toMatchObject({
      kind: 'doc',
      locale: 'en',
    });
  });

  it('sets alt text and keeps the missing-alt list', async () => {
    const described = await makeUpload(t);
    const bare = await makeUpload(t);
    await addMedia(fresh(), { uploadId: described, alt: 'A tree' });
    await addMedia(fresh(), { uploadId: bare, alt: '' });
    const missing = (await listMissingAlt(fresh())).map((m) => m.uploadId);
    expect(missing).toContain(bare);
    expect(missing).not.toContain(described);

    expect(await setAltText(fresh(), bare, { alt: ' A river ' })).toMatchObject({
      alt: 'A river',
    });
    expect((await listMissingAlt(fresh())).map((m) => m.uploadId)).not.toContain(bare);
    const all = await listMedia(fresh());
    expect(all.find((m) => m.uploadId === bare)?.alt).toBe('A river');
    expect(await refusal(setAltText(fresh(), await makeUpload(t), { alt: 'x' }))).toMatchObject({
      code: 'not_found',
    });
  });

  it('needs no alt text for a decorative picture, which isn’t on the missing-alt list', async () => {
    const line = await makeUpload(t);
    expect(
      await addMedia(fresh(), { uploadId: line, alt: 'ignored', decorative: true }),
    ).toMatchObject({ alt: '', decorative: true });
    expect((await listMissingAlt(fresh())).map((m) => m.uploadId)).not.toContain(line);
    // No longer decorative and still undescribed: on the list again.
    await setAltText(fresh(), line, { alt: '' });
    expect((await listMissingAlt(fresh())).map((m) => m.uploadId)).toContain(line);
    expect(await setAltText(fresh(), line, { alt: 'x', decorative: true })).toMatchObject({
      alt: '',
      decorative: true,
    });
  });

  it('waits for a save under way, and refuses removal when that save adds a use', async () => {
    const up = await makeUpload(t);
    await addMedia(fresh(), { uploadId: up, alt: 'Race' });
    const rec = await doc('/docs/m-race', []);
    let settled = false;
    let removal: Promise<unknown> = Promise.resolve();
    await t.app.orm.em.fork().transactional(async (em) => {
      await updateRecord({ ...fresh(), em }, rec.itemId, {
        content: { body: [image(up)] },
        baseVersionId: rec.versionId,
        revision: rec.revision,
      });
      removal = removeMedia(fresh(), up).finally(() => {
        settled = true;
      });
      removal.catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(settled).toBe(false);
    });
    expect(await refusal(removal)).toMatchObject({ code: 'media_in_use' });
  });

  it('refuses to remove media in use, naming the records; removes it once unused', async () => {
    const up = await makeUpload(t);
    const other = await makeUpload(t);
    await addMedia(fresh(), { uploadId: up, alt: 'Logo' });
    const user = await doc('/docs/m-remove', [
      { type: 'gallery', version: 1, settings: { cover: up, items: [{ uploadId: other }] } },
    ]);
    const refused = await refusal(removeMedia(fresh(), up));
    expect(refused).toMatchObject({
      code: 'media_in_use',
      details: {
        records: [{ itemId: user.itemId, path: '/docs/m-remove', title: '/docs/m-remove' }],
      },
    });
    await updateRecord(fresh(), user.itemId, {
      content: { body: [] },
      baseVersionId: user.versionId,
      revision: user.revision,
    });
    await removeMedia(fresh(), up);
    // The upload goes with it, in publish's job (its files in uploads' job after, which needs a
    // bucket this test doesn't make).
    await drainJobs(t.app).catch(() => undefined);
    const left = await t.app.orm.em
      .fork()
      .execute('select count(*)::int as n from uploads where id = ?', [up]);
    expect(left).toEqual([{ n: 0 }]);
    // Nothing in the library under an unknown ID.
    expect(await listMedia(fresh(), { uploadId: other })).toEqual([]);
    expect(await listMedia(fresh(), { uploadId: up })).toEqual([]);
    expect(await refusal(removeMedia(fresh(), up))).toMatchObject({ code: 'not_found' });
  });

  it('refuses an upload of another kind, past its day, or missing', async () => {
    for (const uploadId of [
      await makeUpload(t, { kind: 'photo' }),
      await makeUpload(t, { expired: true }),
      '0190a8a0-0000-7000-8000-0000000000ff',
    ]) {
      expect(await refusal(addMedia(fresh(), { uploadId, alt: '' }))).toMatchObject({
        code: 'not_media',
      });
    }
  });

  it('drops a medium whose upload is gone: from the list, then its row at retention', async () => {
    const up = await makeUpload(t);
    await addMedia(fresh(), { uploadId: up, alt: 'Gone soon' });
    await t.app.orm.em.fork().execute('delete from uploads where id = ?', [up]);
    expect(await listMedia(fresh(), { uploadId: up })).toEqual([]);
    // Only the library's hook: uploads' own would reach for storage.
    const [, retain] = [...onRetention.answers(t.app)].find(([key]) => key === 'publish') ?? [];
    await retain?.(t.app.ctx(), RETENTION_DEFAULTS);
    const rows = await t.app.orm.em
      .fork()
      .execute('select count(*)::int as n from publish_media where upload_id = ?', [up]);
    expect(rows).toEqual([{ n: 0 }]);
  });

  it('reads upload IDs at declared paths, skipping blocks it can’t read', () => {
    expect(valuesAt({ a: [{ b: 1 }, { b: 2 }, 3] }, ['a', '*', 'b'])).toEqual([1, 2]);
    expect(valuesAt({ a: 1 }, ['a', '*'])).toEqual([]);
    expect(valuesAt(null, ['a'])).toEqual([]);
    const blocks = new Map([['gallery', gallery]]);
    expect(uploadIdsIn(blocks, 'not a body')).toEqual(new Set());
    expect(
      uploadIdsIn(blocks, [
        { type: 'gallery', version: 1, settings: { cover: 'c', items: [{ uploadId: 'i' }] } },
        { type: 'gallery', version: 9, settings: { cover: 'newer' } },
        { type: 'missing', version: 1, settings: { cover: 'x' } },
      ]),
    ).toEqual(new Set(['c', 'i']));
  });
});

it('has no library in a product without uploads', async () => {
  const t = await recordsApp();
  try {
    const ctx = t.app.ctx({ actor: owner });
    await expect(listMedia(ctx)).rejects.toMatchObject({ code: 'not_media' });
    await expect(forgetGoneMedia(ctx)).resolves.toBeUndefined();
  } finally {
    await t.close();
  }
});
