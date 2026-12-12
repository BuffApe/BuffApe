// Content code checks on every draft save, the provenance columns, the set state `qa`, and the
// migration that adds them.
import { diffSql, migrateDown, migrateUp, runSeeds } from '@buffcore/db';
import { type Actor, type Ctx, defineModule } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import inbox from '../inbox/manifest.ts';
import { ContentVersion } from './entities.ts';
import { createItem, saveDraft } from './items.ts';
import { contentKinds } from './kinds.ts';
import content from './manifest.ts';
import { addVersion, holdSet, releaseSet, submitSet } from './sets.ts';

/** Test-only: a `tip` kind with two code checks (one reads the language). */
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  contributes: [
    contentKinds.add({
      tip: {
        schema: z.object({ text: z.string().min(1).max(200) }),
        checks: {
          no_links: (tip) =>
            (tip as { text: string }).text.includes('http') ? 'has a link' : undefined,
          length: (tip, { locale }) =>
            (tip as { text: string }).text.length > (locale === 'es' ? 40 : 30)
              ? 'too long'
              : undefined,
        },
      },
    }),
  ],
});

const ownerActor: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
const owner = actAs(ownerActor);
const base = '/v1/admin/content';
const RUN = '01928c6e-7000-7000-8000-000000000001';

describe('content checks and provenance', () => {
  let t: TestApp;
  const ok = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) => {
    const res = await t.server.inject({
      method,
      url: `${base}${url}`,
      headers: owner,
      ...(payload ? { payload } : {}),
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  /** What a run's job passes: no person acting. */
  const ctx = () => ({ app: t.app, em: t.app.orm.em.fork(), actor: null, locale: 'en' }) as Ctx;
  /** A set holding this item's draft, held by a run in `qa`. */
  const setInQa = async (versionId: string) => {
    const set = await ok('POST', '/sets', { kind: 'tips', title: 'Held' });
    await ok('POST', `/sets/${set.id}/versions`, { versionId });
    await t.app.orm.em
      .fork()
      .execute(`update content_sets set state = 'qa' where id = ?`, [set.id]);
    return set;
  };

  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit, inbox, content, testing] });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('runs the checks on a hand save, stores them on the draft and still saves it', async () => {
    const item = await ok('POST', '/items', {
      kind: 'tip',
      key: 'checked',
      locale: 'en',
      content: { text: 'Short.' },
    });
    expect(item.versions[0]).toMatchObject({
      checks: { no_links: null, length: null },
      runId: null,
      qa: null,
    });

    const saved = await ok('PUT', `/items/${item.id}/draft`, {
      content: { text: 'See http://example.com for every tip we have.' },
    });
    expect(saved).toMatchObject({
      editedByHand: true,
      checks: { no_links: 'has a link', length: 'too long' },
    });
    const version = await ok('GET', `/items/${item.id}/versions/${saved.id}`);
    expect(version.checks).toEqual({ no_links: 'has a link', length: 'too long' });

    // A set's detail shows the failing check to its reviewer.
    const set = await ok('POST', '/sets', { kind: 'tips', title: 'Checked' });
    await ok('POST', `/sets/${set.id}/versions`, { versionId: saved.id });
    expect((await ok('GET', `/sets/${set.id}`)).versions[0].checks.no_links).toBe('has a link');
  });

  it('gives a check the language: a variant reruns them', async () => {
    const item = await ok('POST', '/items', {
      kind: 'tip',
      key: 'lengthy',
      locale: 'en',
      content: { text: 'Thirty-five characters, roughly so.' },
    });
    expect(item.versions[0].checks.length).toBe('too long');
    const set = await ok('POST', '/sets', { kind: 'tips', title: 'Lengthy' });
    await ok('POST', `/sets/${set.id}/versions`, { versionId: item.versions[0].id });
    await ok('POST', `/sets/${set.id}/submit`);
    await ok('POST', `/sets/${set.id}/publish`);
    const variant = await ok('POST', `/items/${item.id}/variants`, { locale: 'es' });
    expect(variant.versions[0].checks.length).toBeNull();
  });

  it('refuses edits to a draft whose set is in qa, except from the run holding it', async () => {
    const item = await ok('POST', '/items', {
      kind: 'tip',
      key: 'held',
      locale: 'en',
      content: { text: 'Before.' },
    });
    const draftId = item.versions[0].id;
    const set = await setInQa(draftId);

    const res = await t.server.inject({
      method: 'PUT',
      url: `${base}/items/${item.id}/draft`,
      headers: owner,
      payload: { content: { text: 'Sneaky' } },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      code: 'set_state',
      messageKey: 'content.errors.setState.qa',
    });
    for (const [method, url] of [
      ['POST', `/sets/${set.id}/submit`],
      ['POST', `/sets/${set.id}/publish`],
    ] as const) {
      const refused = await t.server.inject({ method, url: `${base}${url}`, headers: owner });
      expect(refused.statusCode, url).toBe(409);
    }

    // The run writes: its ID is recorded, and a QA result on the old content clears.
    await t.app.orm.em.fork().nativeUpdate(
      ContentVersion,
      { id: draftId },
      {
        qa: { passed: false, attempts: 1, reasons: [{ attempt: 1, check: null, text: 'vague' }] },
      },
    );
    const written = await saveDraft(ctx(), item.id, { text: 'After.' }, { runId: RUN });
    expect(written).toMatchObject({ id: draftId, runId: RUN, qa: null });
  });

  it('records the run on an item it creates', async () => {
    const item = await createItem(
      ctx(),
      { kind: 'tip', key: 'generated', locale: 'en', content: { text: 'Made.' } },
      { runId: RUN },
    );
    expect(item.versions[0]).toMatchObject({ runId: RUN, editedByHand: false });
  });

  it("a run's draft isn't a hand edit, though a person started the run", async () => {
    const asOwner = () => ({ ...ctx(), actor: ownerActor });
    const item = await createItem(
      asOwner(),
      { kind: 'tip', key: 'started-by-owner', locale: 'en', content: { text: 'Made.' } },
      { runId: RUN },
    );
    expect(item.versions[0]?.editedByHand).toBe(false);
    const saved = await saveDraft(asOwner(), item.id, { text: 'Again.' }, { runId: RUN });
    expect(saved.editedByHand).toBe(false);
  });

  it('records who saved a draft last, and when, while its starter stays', async () => {
    const asOwner = () => ({ ...ctx(), actor: ownerActor });
    const item = await createItem(asOwner(), {
      kind: 'tip',
      key: 'saved-by',
      locale: 'en',
      content: { text: 'Made.' },
    });
    await saveDraft(asOwner(), item.id, { text: 'First.' });
    const before = Date.now();
    await saveDraft(ctx(), item.id, { text: 'Second.' });
    const row = await t.app.orm.em.fork().findOneOrFail(ContentVersion, { itemId: item.id });
    expect(row).toMatchObject({ createdBy: MINIMAL.owner.id, updatedBy: 'system' });
    expect(row.updatedAt?.getTime()).toBeGreaterThanOrEqual(before);
  });

  it('a run holds a set: adds and submits in qa, and a set back from review keeps one review item', async () => {
    const reviews = (setId: string) =>
      t.app.orm.em
        .fork()
        .execute<{ status: string }[]>('select status from inbox_items where ref = ?', [
          `content_set:${setId}`,
        ]);
    const item = await createItem(
      ctx(),
      { kind: 'tip', key: 'run-held', locale: 'en', content: { text: 'Held.' } },
      { runId: RUN },
    );
    const set = await ok('POST', '/sets', { kind: 'tips', title: 'Run' });
    expect((await holdSet(ctx(), set.id)).state).toBe('qa');
    const versionId = item.versions[0]?.id ?? '';
    // Only the run adds to a set it holds.
    await expect(addVersion(ctx(), set.id, versionId)).rejects.toMatchObject({ code: 'set_state' });
    await addVersion(ctx(), set.id, versionId, { runId: RUN });
    await expect(submitSet(ctx(), set.id)).rejects.toMatchObject({ code: 'set_state' });
    expect((await submitSet(ctx(), set.id, { runId: RUN })).state).toBe('in_review');
    expect(await reviews(set.id)).toEqual([{ status: 'open' }]);

    // Back to a run from review, and to review again: still one open review item.
    await holdSet(ctx(), set.id);
    expect((await submitSet(ctx(), set.id, { runId: RUN })).state).toBe('in_review');
    expect(await reviews(set.id)).toEqual([{ status: 'open' }]);

    // A run that lets go returns the set to where it came from.
    await holdSet(ctx(), set.id);
    expect((await releaseSet(ctx(), set.id)).state).toBe('in_review');
    await ok('POST', `/sets/${set.id}/send-back`, { note: 'Again' });
    await holdSet(ctx(), set.id);
    expect((await releaseSet(ctx(), set.id)).state).toBe('drafting');
  });

  it('round-trips its migrations', async () => {
    const em = t.app.orm.em.fork();
    await em.execute(`update content_sets set state = 'qa' where title = 'Held'`);
    const columns = async () =>
      (
        await em.execute<{ n: number }[]>(
          `select count(*)::int as n from information_schema.columns
           where table_name = 'content_versions' and column_name in ('checks', 'run_id', 'qa')`,
        )
      )[0]?.n;
    const savedBy = async () =>
      (
        await em.execute<{ n: number }[]>(
          `select count(*)::int as n from information_schema.columns
           where table_name = 'content_versions' and column_name in ('updated_by', 'updated_at')`,
        )
      )[0]?.n;
    expect(await migrateDown(em, t.app.migrationSets())).toBe('content/0003-saved-by');
    expect(await savedBy()).toBe(0);
    expect(await migrateDown(em, t.app.migrationSets())).toBe('content/0002-checks-provenance');
    expect(await columns()).toBe(0);
    const [held] = await em.execute<{ state: string }[]>(
      `select state from content_sets where title = 'Held'`,
    );
    expect(held?.state).toBe('drafting');
    expect(await migrateUp(em, t.app.migrationSets())).toEqual([
      'content/0002-checks-provenance',
      'content/0003-saved-by',
    ]);
    expect(await columns()).toBe(3);
    expect(await savedBy()).toBe(2);
    expect((await diffSql(t.app.orm)).up).not.toMatch(/"content_versions"/);
  });
});
