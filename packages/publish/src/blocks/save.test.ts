// @vitest-environment node
// Blocks on save and before publish (contract 1): an old version saved at the current one, each
// problem refused with its code and its block's path, a block its kind doesn't allow, and a draft
// this release can't show kept from going live. The core blocks come with publish itself.

import type { SavedBlock } from '@buffcore/contracts/content';
import { MAX_BLOCKS } from '@buffcore/contracts/content';
import { ContentVersion } from '@buffcore/modules/content';
import { owner, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRecord, getRecord, publishRecord, updateRecord } from '../records/index.ts';
import { createApp } from './test-app.ts';

const UPLOAD = '0190a8a0-0000-7000-8000-000000000001';
const para = (text: string, id?: string): SavedBlock => ({
  type: 'paragraph',
  version: 1,
  ...(id ? { id } : {}),
  settings: { text },
});

describe('blocks on save and publish', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createApp();
  });
  afterAll(() => t?.close());

  const fresh = () => t.app.ctx({ actor: owner });
  const save = (path: string, body: SavedBlock[], kind = 'doc') =>
    createRecord(fresh(), {
      kind,
      locale: 'en',
      content: { title: 'T', path, fields: {}, body },
    });
  const refusal = async (p: Promise<unknown>) => {
    const error = (await p.then(
      () => null,
      (e: unknown) => e,
    )) as { code: string; details?: { issues?: unknown[]; problems?: unknown[] } } | null;
    expect(error, 'expected a refusal').not.toBeNull();
    return error as { code: string; details?: { issues?: unknown[]; problems?: unknown[] } };
  };
  const stored = async (itemId: string) =>
    (await getRecord(t.app, t.app.orm.em.fork(), itemId)).content.body;

  it('saves a block at an old version at its current one, upgrades run in order', async () => {
    const made = await save('/docs/old', [
      para('Intro'),
      { type: 'note', version: 1, settings: { body: 'Careful' } },
      { type: 'note', version: 2, settings: { text: 'Later', trail: [] } },
      { type: 'heading', version: 1, settings: { level: 2, text: 'Install' } },
      { type: 'image', version: 1, settings: { uploadId: UPLOAD, alt: 'A chart' } },
    ]);
    expect(await stored(made.itemId)).toEqual([
      para('Intro'),
      { type: 'note', version: 3, settings: { text: 'Careful', tone: 'plain', trail: [1, 2] } },
      { type: 'note', version: 3, settings: { text: 'Later', tone: 'plain', trail: [2] } },
      { type: 'heading', version: 1, settings: { level: 2, text: 'Install' } },
      { type: 'image', version: 1, settings: { uploadId: UPLOAD, alt: 'A chart' } },
    ]);
    // An update upgrades the body it sends too.
    const updated = await updateRecord(fresh(), made.itemId, {
      baseVersionId: made.versionId,
      revision: made.revision,
      content: { body: [{ type: 'note', version: 1, id: 'tip', settings: { body: 'New' } }] },
    });
    expect(updated.content.body).toEqual([
      {
        type: 'note',
        version: 3,
        id: 'tip',
        settings: { text: 'New', tone: 'plain', trail: [1, 2] },
      },
    ]);
  });

  it('refuses a wrong setting with its exact path, saving nothing', async () => {
    const bad = await refusal(
      save('/docs/bad-setting', [
        para('a'),
        para('b'),
        para('c'),
        { type: 'heading', version: 1, settings: { level: 2, text: '' } },
      ]),
    );
    expect(bad.code).toBe('invalid_settings');
    expect(bad.details?.issues).toEqual([
      { path: 'body/content/body/3/settings/text', message: expect.any(String) },
    ]);
    // A setting the block doesn't have is refused at its own name.
    const extra = await refusal(
      save('/docs/extra', [{ type: 'paragraph', version: 1, settings: { text: 'x', size: 2 } }]),
    );
    expect(extra.details?.issues).toEqual([
      { path: 'body/content/body/0/settings/size', message: expect.any(String) },
    ]);
    const rows = await t.app.orm.em
      .fork()
      .execute("select count(*)::int as n from content_items where key like 'docs.bad-setting%'");
    expect(rows).toEqual([{ n: 0 }]);
  });

  it('refuses an unknown type and a newer version on save', async () => {
    const unknown = await refusal(
      save('/docs/unknown', [{ type: 'hero', version: 1, settings: {} }]),
    );
    expect(unknown.code).toBe('unknown_type');
    expect(unknown.details?.issues).toEqual([
      { path: 'body/content/body/0/type', message: 'unknown_type' },
    ]);
    const newer = await refusal(save('/docs/newer', [para('a'), { ...para('b'), version: 2 }]));
    expect(newer.code).toBe('newer_version');
    expect(newer.details?.issues).toEqual([
      { path: 'body/content/body/1/version', message: 'newer_version' },
    ]);
  });

  it('refuses an upgrade that gives invalid settings, or that fails', async () => {
    const invalid = await refusal(
      save('/docs/tally', [{ type: 'tally', version: 1, settings: {} }]),
    );
    expect(invalid.code).toBe('invalid_settings');
    expect(invalid.details?.issues).toEqual([
      { path: 'body/content/body/0/settings/count', message: expect.any(String) },
    ]);
    const failed = await refusal(
      save('/docs/fragile', [{ type: 'fragile', version: 1, settings: {} }]),
    );
    expect(failed.code).toBe('upgrade_failed');
    expect(failed.details?.problems).toEqual([expect.objectContaining({ from: 1 })]);
  });

  it('refuses a duplicate block ID', async () => {
    const twice = await refusal(save('/docs/twice', [para('a', 'one'), para('b', 'one')]));
    expect(twice.code).toBe('duplicate_id');
    expect(twice.details?.issues).toEqual([
      { path: 'body/content/body/1/id', message: 'duplicate_id' },
    ]);
  });

  it('holds at most 500 blocks', async () => {
    const full = Array.from({ length: MAX_BLOCKS }, (_, i) => para(`p${i}`));
    const made = await save('/docs/full', full);
    expect(await stored(made.itemId)).toHaveLength(MAX_BLOCKS);
    const over = await refusal(save('/docs/over', [...full, para('one more')]));
    expect(over.code).toBe('validation_failed');
    expect(JSON.stringify(over.details)).toContain('body/content/body');
  });

  it('refuses a block its kind doesn’t allow, on save and on publish', async () => {
    const image = { type: 'image', version: 1, settings: { uploadId: UPLOAD, alt: '' } };
    const refused = await refusal(save('/limited', [para('a'), image], 'page'));
    expect(refused.code).toBe('not_allowed');
    expect(refused.details?.issues).toEqual([
      { path: 'body/content/body/1/type', message: 'not_allowed' },
    ]);
    // The same block is fine on a kind without a list; a page takes what its list names.
    expect((await save('/docs/any', [image])).status).toBe('draft');
    const made = await save('/limited', [para('a')], 'page');
    await t.app.orm.em
      .fork()
      .nativeUpdate(
        ContentVersion,
        { id: made.versionId },
        { content: { title: 'T', path: '/limited', fields: {}, body: [image] } },
      );
    const publish = await refusal(
      publishRecord(fresh(), made.itemId, {
        versionId: made.versionId,
        revision: made.revision as string,
      }),
    );
    expect(publish.code).toBe('not_allowed');
    expect(publish.details?.issues).toEqual([
      { path: 'draft/body/0/type', message: 'not_allowed' },
    ]);
  });

  it('refuses to publish a draft holding a block this release lacks', async () => {
    const made = await save('/docs/publish', [para('a')]);
    const em = t.app.orm.em.fork();
    const draftWith = (block: SavedBlock) =>
      em.nativeUpdate(
        ContentVersion,
        { id: made.versionId },
        { content: { title: 'T', path: '/docs/publish', fields: {}, body: [para('a'), block] } },
      );
    await draftWith({ ...para('b'), version: 2 });
    const newer = await refusal(
      publishRecord(fresh(), made.itemId, {
        versionId: made.versionId,
        revision: made.revision as string,
      }),
    );
    expect(newer.code).toBe('newer_version');
    expect(newer.details?.issues).toEqual([
      { path: 'draft/body/1/version', message: 'newer_version' },
    ]);
    await draftWith({ type: 'hero', version: 1, settings: {} });
    const unknown = await refusal(
      publishRecord(fresh(), made.itemId, {
        versionId: made.versionId,
        revision: made.revision as string,
      }),
    );
    expect(unknown.code).toBe('unknown_type');
    expect((await getRecord(t.app, em.fork(), made.itemId)).status).toBe('draft');
    // A draft this release can show publishes.
    await draftWith(para('b'));
    const live = await publishRecord(fresh(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
    });
    expect(live.status).toBe('published');
  });
});
