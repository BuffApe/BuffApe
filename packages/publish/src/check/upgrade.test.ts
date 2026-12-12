// @vitest-environment node
// Upgrades happen on read and on save, never in bulk: a record read through the records API comes
// back at this release's block versions while still stored at the old ones; its next save stores
// it upgraded and emits `content_blocks_upgraded`; and a record saved by a newer release refuses
// a save here (the older release after a rollback), saying so, with nothing lost.

import { owner, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import en from '../locales/en.ts';
import { getRecord, updateRecord } from '../records/index.ts';
import { bodyOf, createApp, currentNote, oldNote, para, seed } from './testing.ts';

describe('upgrades on read and on save', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createApp();
  });
  afterAll(() => t?.close());

  const ctx = () => t.app.ctx({ actor: owner });
  const upgradedEvents = () =>
    t.app.orm.em
      .fork()
      .execute<{ props: Record<string, unknown>; subject_type: string; subject_id: string }[]>(
        "select props, subject_type, subject_id from events where name = 'content_blocks_upgraded'",
      );

  it('reads a record at the current versions while it stays stored at the old ones', async () => {
    const made = await seed(t, '/docs/read', [
      para('p'),
      oldNote('Old'),
      { type: 'gone', version: 1, settings: {} },
    ]);
    const read = await getRecord(t.app, t.app.orm.em.fork(), made.itemId);
    // A block this release can't show is left as stored, for the renderer to skip.
    expect(read.content.body).toEqual([
      para('p'),
      currentNote('Old'),
      { type: 'gone', version: 1, settings: {} },
    ]);
    expect(await bodyOf(t, made.versionId)).toEqual([
      para('p'),
      oldNote('Old'),
      { type: 'gone', version: 1, settings: {} },
    ]);
  });

  it('stores the body upgraded on the next save, and says so', async () => {
    const made = await seed(t, '/docs/save', [
      oldNote('One'),
      { type: 'note', version: 2, settings: { text: 'Two' } },
    ]);
    const before = (await upgradedEvents()).length;
    const saved = await updateRecord(ctx(), made.itemId, {
      content: { title: 'Saved' },
      baseVersionId: made.versionId,
      revision: made.revision,
    });
    expect(await bodyOf(t, saved.versionId)).toEqual([currentNote('One'), currentNote('Two')]);
    const events = await upgradedEvents();
    expect(events.slice(before)).toEqual([
      {
        subject_type: 'content_item',
        subject_id: made.itemId,
        props: { version: saved.versionId, upgraded: 2, blocks: 2 },
      },
    ]);
    // A save with nothing to upgrade says nothing.
    await updateRecord(ctx(), made.itemId, {
      content: { title: 'Again' },
      baseVersionId: saved.versionId,
      revision: saved.revision,
    });
    expect(await upgradedEvents()).toHaveLength(before + 1);
  });

  it('refuses to save a record a newer release saved, saying how to get it back', async () => {
    const made = await seed(t, '/docs/newer', [{ type: 'note', version: 9, settings: {} }]);
    const error = await updateRecord(ctx(), made.itemId, {
      content: { title: 'Here' },
      baseVersionId: made.versionId,
      revision: made.revision,
    }).catch((e: unknown) => e as { code: string; messageKey: keyof typeof en });
    expect(error).toMatchObject({ code: 'newer_version' });
    expect(en[(error as { messageKey: keyof typeof en }).messageKey]).toBe(
      'This block was saved by a newer release of this product: redeploy it, or edit it there.',
    );
    // Nothing lost: the newer body stays as it was.
    expect(await bodyOf(t, made.versionId)).toEqual([{ type: 'note', version: 9, settings: {} }]);
  });
});
