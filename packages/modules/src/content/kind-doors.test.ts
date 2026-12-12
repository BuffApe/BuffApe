// A kind's schema built from the app, a kind another package writes (content's generic doors
// refuse it, naming the action to use), and taking an item down.
import { runSeeds } from '@buffcore/db';
import { type Actor, defineModule } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import inbox from '../inbox/manifest.ts';
import { createItem, saveDraft } from './items.ts';
import { contentKinds } from './kinds.ts';
import content from './manifest.ts';
import { publishSet, unpublishItem } from './publish.ts';
import { addVersion, createSet, submitSet } from './sets.ts';

const writtenBy = {
  create: 'notes.create_note',
  update: 'notes.update_note',
  publish: 'notes.publish_note',
  rollBack: 'notes.roll_back_note',
};

/** Test-only: `sized` checks against the app it runs in; `note` is written by its own actions. */
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  contributes: [
    contentKinds.add({
      sized: { schema: (app) => z.object({ text: z.string().max(app.product.name.length) }) },
      note: { schema: z.object({ text: z.string() }), writtenBy },
    }),
  ],
});

const ownerActor: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
const owner = actAs(ownerActor);
const base = '/v1/admin/content';

describe('content kinds and doors', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit, inbox, content, testing] });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  const ctx = () => t.app.ctx({ actor: ownerActor });
  const call = (method: 'POST' | 'PUT', url: string, payload: object = {}) =>
    t.server.inject({ method, url: `${base}${url}`, headers: owner, payload });

  it('checks a kind against the schema its function builds from the app', async () => {
    const long = 'x'.repeat(t.app.product.name.length + 1);
    const res = await call('POST', '/items', {
      kind: 'sized',
      key: 'a',
      locale: 'en',
      content: { text: long },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().details.issues).toEqual([
      expect.objectContaining({ path: 'body/content/text' }),
    ]);
    const ok = await call('POST', '/items', {
      kind: 'sized',
      key: 'a',
      locale: 'en',
      content: { text: 'x' },
    });
    expect(ok.statusCode, ok.body).toBe(200);
  });

  it('refuses a kind another package writes at every generic door, naming its action', async () => {
    const refused = async (res: { statusCode: number; json(): unknown }, action: string) => {
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: 'kind_guarded', details: { action } });
    };
    await refused(
      await call('POST', '/items', {
        kind: 'note',
        key: 'n',
        locale: 'en',
        content: { text: 'x' },
      }),
      'notes.create_note',
    );
    // Written by its package's own functions, which content's doors then refuse.
    const item = await createItem(ctx(), {
      kind: 'note',
      key: 'n',
      locale: 'en',
      content: { text: 'x' },
    });
    const draftId = item.versions[0]?.id as string;
    await refused(
      await call('PUT', `/items/${item.id}/draft`, { content: { text: 'y' } }),
      'notes.update_note',
    );
    const set = await createSet(ctx(), { kind: 'notes', title: 'Notes' });
    await refused(
      await call('POST', `/sets/${set.id}/versions`, { versionId: draftId }),
      'notes.publish_note',
    );
    await addVersion(ctx(), set.id, draftId);
    await submitSet(ctx(), set.id);
    await refused(await call('POST', `/sets/${set.id}/publish`), 'notes.publish_note');
    await publishSet(ctx(), set.id);
    await refused(await call('POST', `/sets/${set.id}/roll-back`), 'notes.roll_back_note');
    await refused(
      await call('POST', `/items/${item.id}/variants`, { locale: 'es' }),
      'notes.create_note',
    );
  });

  it('takes an item down, keeping its draft, and refuses one that isn’t live', async () => {
    const item = await createItem(ctx(), {
      kind: 'sized',
      key: 'down',
      locale: 'en',
      content: { text: 'a' },
    });
    const set = await createSet(ctx(), { kind: 'sized', title: 'Down' });
    await addVersion(ctx(), set.id, item.versions[0]?.id as string);
    await submitSet(ctx(), set.id);
    await publishSet(ctx(), set.id);
    const draft = await saveDraft(ctx(), item.id, { text: 'b' });
    await unpublishItem(ctx(), item.id);
    const [row] = await t.app.orm.em
      .fork()
      .execute<{ live_version_id: string | null; draft_version_id: string }[]>(
        'select live_version_id, draft_version_id from content_items where id = ?',
        [item.id],
      );
    expect(row).toEqual({ live_version_id: null, draft_version_id: draft.id });
    const states = await t.app.orm.em
      .fork()
      .execute('select state from content_versions where item_id = ? order by version_no', [
        item.id,
      ]);
    expect(states).toEqual([{ state: 'previous' }, { state: 'draft' }]);
    await expect(unpublishItem(ctx(), item.id)).rejects.toMatchObject({ code: 'not_live' });
  });
});
