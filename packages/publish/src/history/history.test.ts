// @vitest-environment node
// History and restore (CT11): versions listed newest first with their state, who saved them and
// what changed; a restore makes a draft and leaves the live version alone until a publish; a newer
// draft is named and kept unless the caller confirms; an old block comes back upgraded.

import type { SavedBlock } from '@buffcore/contracts/content';
import { ContentVersion } from '@buffcore/modules/content';
import { MINIMAL, owner, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../media/testing.ts';
import {
  createRecord,
  getRecord,
  publishRecord,
  redirectAt,
  scheduleRecord,
  updateRecord,
} from '../records/index.ts';
import { blockChanges, getVersionBody, listVersions, restoreVersion } from './index.ts';

const para = (text: string, id?: string): SavedBlock => ({
  type: 'paragraph',
  version: 1,
  ...(id ? { id } : {}),
  settings: { text },
});

describe('history and restore', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createApp();
  });
  afterAll(() => t?.close());

  const fresh = () => t.app.ctx({ actor: owner });
  const em = () => t.app.orm.em.fork();
  /** The record's draft revision as an editor sees it now. */
  const rev = async (itemId: string) => (await getRecord(t.app, em(), itemId)).revision;
  const refusal = async (p: Promise<unknown>) => {
    const error = (await p.then(
      () => null,
      (e: unknown) => e,
    )) as { code: string; details?: Record<string, unknown> } | null;
    expect(error, 'expected a refusal').not.toBeNull();
    return error as { code: string; details?: Record<string, unknown> };
  };

  /** A record published twice (v1 then v2) with a third version as its draft. */
  async function threeVersions(path: string) {
    const v1 = await createRecord(fresh(), {
      kind: 'doc',
      locale: 'en',
      content: { title: 'First', path, summary: 'Old', fields: {}, body: [para('a', 'a')] },
    });
    await publishRecord(fresh(), v1.itemId, {
      versionId: v1.versionId,
      revision: v1.revision as string,
    });
    const v2 = await updateRecord(fresh(), v1.itemId, {
      content: { title: 'Second', summary: undefined, body: [para('a2', 'a'), para('b')] },
      baseVersionId: null,
      revision: null,
    });
    await publishRecord(fresh(), v1.itemId, {
      versionId: v2.versionId,
      revision: v2.revision as string,
    });
    const v3 = await updateRecord(fresh(), v1.itemId, {
      content: { path: `${path}-moved`, body: [para('b')] },
      baseVersionId: null,
      revision: null,
    });
    return {
      itemId: v1.itemId,
      v1: v1.versionId,
      v2: v2.versionId,
      v3: v3.versionId,
      rev3: v3.revision as string,
    };
  }

  it('lists versions newest first, with state, who saved each, and what changed', async () => {
    const r = await threeVersions('/docs/history');
    // A version saved before content kept its last saver names its starter.
    await em().nativeUpdate(ContentVersion, { id: r.v1 }, { updatedBy: null, updatedAt: null });
    const versions = await listVersions(t.app, em(), r.itemId);
    expect(versions.map((v) => [v.versionNo, v.versionId, v.state])).toEqual([
      [3, r.v3, 'draft'],
      [2, r.v2, 'live'],
      [1, r.v1, 'previous'],
    ]);
    // Content keeps who started each version: the owner here, as the seeded operator.
    expect(versions.every((v) => v.savedBy === MINIMAL.owner.id)).toBe(true);
    expect(versions.every((v) => !Number.isNaN(Date.parse(v.savedAt)))).toBe(true);
    expect(versions[1]?.publishedAt).not.toBeNull();
    expect(versions[0]?.publishedAt).toBeNull();
    expect(versions.map((v) => v.changes)).toEqual([
      { title: false, path: true, blocks: { added: 0, removed: 1, changed: 0 } },
      { title: true, path: false, blocks: { added: 1, removed: 0, changed: 1 } },
      null,
    ]);
    expect(versions[0]).toMatchObject({ title: 'Second', path: '/docs/history-moved' });
    // A second person saves the draft in place: it names them, and when.
    const editor = '01928c6e-0000-7000-8000-0000000000e1';
    const at = Date.now();
    await updateRecord(
      t.app.ctx({ actor: { kind: 'operator', id: editor, roles: ['owner'] } }),
      r.itemId,
      {
        content: { title: 'Third' },
        baseVersionId: r.v3,
        revision: r.rev3,
      },
    );
    const [draft] = await listVersions(t.app, em(), r.itemId);
    expect(draft).toMatchObject({ versionId: r.v3, savedBy: editor, title: 'Third' });
    expect(Date.parse(draft?.savedAt ?? '')).toBeGreaterThanOrEqual(at - 1000);
  });

  it('reads one version’s body, and refuses a version of another record', async () => {
    const r = await threeVersions('/docs/body');
    const other = await threeVersions('/docs/body-other');
    expect((await getVersionBody(t.app, em(), r.itemId, r.v1)).content).toMatchObject({
      title: 'First',
      body: [para('a', 'a')],
    });
    expect(await refusal(getVersionBody(t.app, em(), r.itemId, other.v1))).toMatchObject({
      code: 'not_found',
    });
    expect(
      await refusal(
        restoreVersion(fresh(), r.itemId, { versionId: other.v1, revision: await rev(r.itemId) }),
      ),
    ).toMatchObject({ code: 'not_found' });
    expect(await refusal(listVersions(t.app, em(), other.v1))).toMatchObject({
      code: 'not_found',
    });
  });

  it('restores an old version as a draft; the live version stays until a publish', async () => {
    const made = await createRecord(fresh(), {
      kind: 'doc',
      locale: 'en',
      content: { title: 'One', path: '/docs/restore', fields: {}, body: [para('one')] },
    });
    await publishRecord(fresh(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
    });
    const two = await updateRecord(fresh(), made.itemId, {
      content: { title: 'Two', body: [para('two')] },
      baseVersionId: null,
      revision: null,
    });
    await publishRecord(fresh(), made.itemId, {
      versionId: two.versionId,
      revision: two.revision as string,
    });

    const restored = await restoreVersion(fresh(), made.itemId, {
      versionId: made.versionId,
      revision: await rev(made.itemId),
    });
    expect(restored).toMatchObject({
      status: 'published',
      liveVersionId: two.versionId,
      versionNo: 3,
      content: { title: 'One', body: [para('one')] },
    });
    // History is unchanged: the old version is still itself, and a new one was added.
    const versions = await listVersions(t.app, em(), made.itemId);
    expect(versions.map((v) => [v.versionNo, v.state, v.title])).toEqual([
      [3, 'draft', 'One'],
      [2, 'live', 'Two'],
      [1, 'previous', 'One'],
    ]);
    const live = await em().findOneOrFail(ContentVersion, { id: two.versionId });
    expect((live.content as { title: string }).title).toBe('Two');

    const published = await publishRecord(fresh(), made.itemId, {
      versionId: restored.versionId,
      revision: restored.revision as string,
    });
    expect(published).toMatchObject({ liveVersionId: restored.versionId, title: 'One' });
  });

  it('refuses to replace a newer draft unless confirmed, naming it', async () => {
    const r = await threeVersions('/docs/newer');
    await em().nativeUpdate(ContentVersion, { id: r.v3 }, { updatedBy: null, updatedAt: null });
    const publishAt = new Date(Date.now() + 86_400_000).toISOString();
    await scheduleRecord(fresh(), r.itemId, { versionId: r.v3, revision: r.rev3, publishAt });
    const refused = await refusal(
      restoreVersion(fresh(), r.itemId, { versionId: r.v1, revision: await rev(r.itemId) }),
    );
    expect(refused).toMatchObject({
      code: 'draft_would_be_replaced',
      details: { versionId: r.v3, versionNo: 3, savedBy: MINIMAL.owner.id, publishAt },
    });
    expect((await getRecord(t.app, em(), r.itemId)).content.path).toBe('/docs/newer-moved');

    const restored = await restoreVersion(fresh(), r.itemId, {
      versionId: r.v1,
      revision: await rev(r.itemId),
      replaceDraft: true,
    });
    // The draft was replaced whole: its moved path freed, the old summary back, its schedule gone.
    expect(restored).toMatchObject({
      versionId: r.v3,
      publishAt: null,
      status: 'published',
      content: { title: 'First', path: '/docs/newer', summary: 'Old', body: [para('a', 'a')] },
    });
    // Restoring the draft itself changes nothing.
    expect(
      await restoreVersion(fresh(), r.itemId, { versionId: r.v3, revision: await rev(r.itemId) }),
    ).toEqual(restored);
  });

  it('refuses a restore after a save the caller hadn’t seen, and gives the draft a new revision', async () => {
    const r = await threeVersions('/docs/stale');
    // Another person saves the draft after this caller read it: the caller's revision is stale.
    await updateRecord(fresh(), r.itemId, {
      content: { title: 'Theirs' },
      baseVersionId: r.v3,
      revision: r.rev3,
    });
    const theirs = await rev(r.itemId);
    for (const revision of [r.rev3, null])
      expect(
        await refusal(
          restoreVersion(fresh(), r.itemId, { versionId: r.v1, revision, replaceDraft: true }),
        ),
      ).toMatchObject({ code: 'draft_stale' });
    expect((await getRecord(t.app, em(), r.itemId)).content.title).toBe('Theirs');

    // With the revision it saw, the restore saves under a new one: the old one is stale after it.
    const restored = await restoreVersion(fresh(), r.itemId, {
      versionId: r.v1,
      revision: theirs,
      replaceDraft: true,
    });
    expect(restored).toMatchObject({ versionId: r.v3, content: { title: 'First' } });
    expect(restored.revision).toMatch(/^[0-9a-f]{32}$/);
    expect(restored.revision).not.toBe(theirs);
    expect(
      await refusal(
        updateRecord(fresh(), r.itemId, {
          content: { title: 'Late' },
          baseVersionId: r.v3,
          revision: theirs,
        }),
      ),
    ).toMatchObject({ code: 'draft_stale' });
  });

  it('brings an old block back upgraded to this release’s version', async () => {
    const made = await createRecord(fresh(), {
      kind: 'doc',
      locale: 'en',
      content: { title: 'Q', path: '/docs/quote', fields: {}, body: [para('x')] },
    });
    await publishRecord(fresh(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
    });
    // As an earlier release stored it: the quote at version 1.
    await em().nativeUpdate(
      ContentVersion,
      { id: made.versionId },
      {
        content: {
          title: 'Q',
          path: '/docs/quote',
          fields: {},
          body: [{ type: 'quote', version: 1, settings: { words: 'Hello' } }],
        },
      },
    );
    await updateRecord(fresh(), made.itemId, {
      content: { body: [para('newer')] },
      baseVersionId: null,
      revision: null,
    });
    const restored = await restoreVersion(fresh(), made.itemId, {
      versionId: made.versionId,
      revision: await rev(made.itemId),
      replaceDraft: true,
    });
    const quote = { type: 'quote', version: 2, settings: { text: 'Hello', by: 'unknown' } };
    expect(restored.content.body).toEqual([quote]);
    const stored = await em().findOneOrFail(ContentVersion, { id: restored.versionId });
    expect((stored.content as { body: unknown }).body).toEqual([quote]);
  });

  /** A doc published at `from`, then moved to `to` and published again. */
  async function moved(from: string, to: string) {
    const v1 = await createRecord(fresh(), {
      kind: 'doc',
      locale: 'en',
      content: { title: 'Moved', path: from, fields: {}, body: [para('x')] },
    });
    await publishRecord(fresh(), v1.itemId, {
      versionId: v1.versionId,
      revision: v1.revision as string,
    });
    const v2 = await updateRecord(fresh(), v1.itemId, {
      content: { path: to },
      baseVersionId: null,
      revision: null,
    });
    await publishRecord(fresh(), v1.itemId, {
      versionId: v2.versionId,
      revision: v2.revision as string,
    });
    return { itemId: v1.itemId, v1: v1.versionId };
  }

  it('restores across a published move: the old path comes back, the redirect turns round', async () => {
    const r = await moved('/docs/move-a', '/docs/move-b');
    expect(await redirectAt(em(), 'en', '/docs/move-a')).toBe(r.itemId);
    const restored = await restoreVersion(fresh(), r.itemId, {
      versionId: r.v1,
      revision: await rev(r.itemId),
    });
    expect(restored).toMatchObject({ path: '/docs/move-b', content: { path: '/docs/move-a' } });
    await publishRecord(fresh(), r.itemId, {
      versionId: restored.versionId,
      revision: restored.revision as string,
    });
    expect(await redirectAt(em(), 'en', '/docs/move-a')).toBeNull();
    expect(await redirectAt(em(), 'en', '/docs/move-b')).toBe(r.itemId);
  });

  it('refuses a restore onto a path another record holds now', async () => {
    const r = await moved('/docs/taken-a', '/docs/taken-b');
    await createRecord(fresh(), {
      kind: 'doc',
      locale: 'en',
      content: { title: 'New', path: '/docs/taken-a', fields: {}, body: [] },
    });
    expect(
      await refusal(
        restoreVersion(fresh(), r.itemId, { versionId: r.v1, revision: await rev(r.itemId) }),
      ),
    ).toMatchObject({
      code: 'path_taken',
      details: { path: '/docs/taken-a' },
    });
    expect((await getRecord(t.app, em(), r.itemId)).draftVersionId).toBeNull();
  });

  it('refuses a restore of a version with a block this release lacks', async () => {
    const made = await createRecord(fresh(), {
      kind: 'doc',
      locale: 'en',
      content: { title: 'R', path: '/docs/retired', fields: {}, body: [para('x')] },
    });
    await publishRecord(fresh(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
    });
    await em().nativeUpdate(
      ContentVersion,
      { id: made.versionId },
      {
        content: {
          title: 'R',
          path: '/docs/retired',
          fields: {},
          body: [{ type: 'retired', version: 1, settings: {} }],
        },
      },
    );
    await updateRecord(fresh(), made.itemId, {
      content: { title: 'R2', body: [para('y')] },
      baseVersionId: null,
      revision: null,
    });
    // Not confirmed: the draft is named, with no schedule.
    expect(
      await refusal(
        restoreVersion(fresh(), made.itemId, {
          versionId: made.versionId,
          revision: await rev(made.itemId),
        }),
      ),
    ).toMatchObject({ code: 'draft_would_be_replaced', details: { publishAt: null } });
    const refused = await refusal(
      restoreVersion(fresh(), made.itemId, {
        versionId: made.versionId,
        revision: await rev(made.itemId),
        replaceDraft: true,
      }),
    );
    expect(refused.code).toBe('unknown_type');
    expect((await getRecord(t.app, em(), made.itemId)).content.title).toBe('R2');
  });

  it('counts block changes by ID, then by content', () => {
    expect(blockChanges([para('a'), para('a')], [para('a')])).toEqual({
      added: 0,
      removed: 1,
      changed: 0,
    });
    expect(blockChanges([para('a', 'x')], [para('b', 'y')])).toEqual({
      added: 0,
      removed: 0,
      changed: 1,
    });
    expect(blockChanges([], [para('a'), para('b', 'b')])).toEqual({
      added: 2,
      removed: 0,
      changed: 0,
    });
  });
});
