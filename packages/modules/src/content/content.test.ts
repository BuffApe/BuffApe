import { runSeeds, uuidv7 } from '@buffcore/db';
import { type Actor, defineModule } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import inbox from '../inbox/manifest.ts';
import { contentKinds } from './kinds.ts';
import content from './manifest.ts';

/** Test-only: a module that declares the `tip` kind. */
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  contributes: [
    contentKinds.add({ tip: { schema: z.object({ text: z.string().min(1).max(80) }) } }),
  ],
});

const ownerActor: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
const owner = actAs(ownerActor);
const ownerEs = actAs({ ...ownerActor, locale: 'es' });
const support = actAs({ kind: 'operator', id: uuidv7(), roles: ['support'] });

const base = '/v1/admin/content';
type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

describe('content', () => {
  let t: TestApp;
  const call = (
    method: Method,
    url: string,
    payload?: object,
    headers: Record<string, string> = owner,
  ) => t.server.inject({ method, url: `${base}${url}`, headers, ...(payload ? { payload } : {}) });
  /** A call that must succeed; returns its JSON. */
  const ok = async (method: Method, url: string, payload?: object) => {
    const res = await call(method, url, payload);
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const sql = <T>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<T[]>(query, params);

  const newItem = (key: string, text = 'A tip') =>
    ok('POST', '/items', { kind: 'tip', key, locale: 'en', content: { text } });
  /** A set holding `versionIds`, submitted and published. */
  const publishSet = async (title: string, versionIds: string[]) => {
    const set = await ok('POST', '/sets', { kind: 'tips', title });
    for (const versionId of versionIds) await ok('POST', `/sets/${set.id}/versions`, { versionId });
    await ok('POST', `/sets/${set.id}/submit`);
    return ok('POST', `/sets/${set.id}/publish`);
  };
  const reviews = (setId: string) =>
    sql<{ kind: string; status: string; subject: string; resolution: string | null }>(
      'select kind, status, subject, resolution from inbox_items where ref = ? order by created_at, id',
      [`content_set:${setId}`],
    );

  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit, inbox, content, testing] });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('takes a draft through review, send back, publish and roll back', async () => {
    const item = await newItem('flow', 'First');
    const [v1] = item.versions;
    expect(item).toMatchObject({ kind: 'tip', key: 'flow', locale: 'en', liveVersionId: null });
    expect(item.draftVersionId).toBe(v1.id);
    expect(v1).toMatchObject({ versionNo: 1, state: 'draft', editedByHand: true });
    expect(v1.createdBy).toBe(MINIMAL.owner.id);

    const set = await ok('POST', '/sets', { kind: 'tips', title: 'Flow tips' });
    expect(set).toMatchObject({ state: 'drafting', locale: null, createdBy: MINIMAL.owner.id });
    expect(set.displayId).toMatch(/^CS-[A-Z2-9]{6}$/);
    await ok('POST', `/sets/${set.id}/versions`, { versionId: v1.id });

    expect((await ok('POST', `/sets/${set.id}/submit`)).state).toBe('in_review');
    expect(await reviews(set.id)).toEqual([
      { kind: 'set_review', status: 'open', subject: 'Flow tips', resolution: null },
    ]);
    const locked = await call('PUT', `/items/${item.id}/draft`, { content: { text: 'Sneaky' } });
    expect(locked.statusCode).toBe(409);
    expect(locked.json()).toMatchObject({
      code: 'set_state',
      messageKey: 'content.errors.setState.in_review',
      // The console has no catalog for module errors: it shows this sentence.
      message: 'This set is waiting for review. Send it back to change it.',
    });

    const back = await ok('POST', `/sets/${set.id}/send-back`, { note: 'Say more.' });
    expect(back).toMatchObject({ state: 'drafting', note: 'Say more.' });
    expect((await reviews(set.id))[0]).toMatchObject({
      status: 'resolved',
      resolution: 'sent_back',
    });
    const edited = await ok('PUT', `/items/${item.id}/draft`, { content: { text: 'Better' } });
    expect(edited).toMatchObject({ id: v1.id, versionNo: 1, content: { text: 'Better' } });

    await ok('POST', `/sets/${set.id}/submit`);
    const published = await ok('POST', `/sets/${set.id}/publish`);
    expect(published).toMatchObject({ state: 'published', approvedBy: MINIMAL.owner.id });
    expect(published.approvedAt).toEqual(published.publishedAt);
    expect((await reviews(set.id)).map((r) => r.resolution)).toEqual(['sent_back', 'published']);
    const live = await ok('GET', `/items/${item.id}`);
    expect(live).toMatchObject({ liveVersionId: v1.id, draftVersionId: null });
    expect(live.versions[0]).toMatchObject({ state: 'published', publishedAt: expect.any(String) });

    // A new draft is version 2; publishing it makes version 1 previous.
    const v2 = await ok('PUT', `/items/${item.id}/draft`, { content: { text: 'Second' } });
    expect(v2).toMatchObject({ versionNo: 2, state: 'draft' });
    const second = await publishSet('Second tips', [v2.id]);
    const states = async () =>
      (await ok('GET', `/items/${item.id}`)).versions.map((v: { state: string }) => v.state);
    expect((await ok('GET', `/items/${item.id}`)).liveVersionId).toBe(v2.id);
    expect(await states()).toEqual(['published', 'previous']);

    // Rolling back the second set puts version 1 back; rolling back the first leaves nothing live.
    expect((await ok('POST', `/sets/${second.id}/roll-back`)).state).toBe('rolled_back');
    expect((await ok('GET', `/items/${item.id}`)).liveVersionId).toBe(v1.id);
    expect(await states()).toEqual(['previous', 'published']);
    await ok('POST', `/sets/${set.id}/roll-back`);
    expect((await ok('GET', `/items/${item.id}`)).liveVersionId).toBeNull();
    expect(await states()).toEqual(['previous', 'previous']);

    const detail = await ok('GET', `/sets/${set.id}`);
    expect(detail.versions).toEqual([
      expect.objectContaining({ id: v1.id, kind: 'tip', key: 'flow', liveVersionId: null }),
    ]);
    const version = await ok('GET', `/items/${item.id}/versions/${v1.id}`);
    expect(version).toMatchObject({ content: { text: 'Better' }, setId: set.id });
  });

  it('keeps one draft per item and one item per kind, key and language', async () => {
    const item = await newItem('one');
    const first = await ok('PUT', `/items/${item.id}/draft`, { content: { text: 'Two' } });
    const again = await ok('PUT', `/items/${item.id}/draft`, { content: { text: 'Three' } });
    expect(again.id).toBe(first.id);
    expect(first.id).toBe(item.draftVersionId);
    const [row] = await sql<{ n: number }>(
      "select count(*)::int as n from content_versions where item_id = ? and state = 'draft'",
      [item.id],
    );
    expect(row?.n).toBe(1);

    const twin = await call('POST', '/items', {
      kind: 'tip',
      key: 'one',
      locale: 'en',
      content: { text: 'Twin' },
    });
    expect(twin.statusCode).toBe(409);
    expect(twin.json()).toMatchObject({ code: 'item_exists' });
    await ok('POST', '/items', { kind: 'tip', key: 'one', locale: 'es', content: { text: 'Uno' } });
    expect(
      (await call('PUT', `/items/${uuidv7()}/draft`, { content: { text: 'x' } })).statusCode,
    ).toBe(404);
  });

  it("checks content against its kind's schema, in the caller's language", async () => {
    const refuse = (headers: Record<string, string>) =>
      call(
        'POST',
        '/items',
        { kind: 'tip', key: 'bad', locale: 'en', content: { text: 5 } },
        headers,
      );
    const en = await refuse(owner);
    expect(en.statusCode).toBe(400);
    expect(en.json()).toMatchObject({
      code: 'validation_failed',
      messageKey: 'core.errors.validationFailed',
      details: { issues: [{ path: 'body/content/text', message: expect.any(String) }] },
    });
    const es = await refuse(ownerEs);
    expect(es.json().details.issues[0].message).not.toBe(en.json().details.issues[0].message);

    const item = await newItem('checked');
    const draft = await call('PUT', `/items/${item.id}/draft`, { content: { text: '' } });
    expect(draft.json()).toMatchObject({ code: 'validation_failed' });
    expect(draft.json().details.issues[0].path).toBe('body/content/text');

    const unknown = await call(
      'POST',
      '/items',
      { kind: 'constructor', key: 'x', locale: 'en', content: {} },
      ownerEs,
    );
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toMatchObject({ code: 'kind_unknown' });
    expect(unknown.json().message).toContain('tipo de contenido');
    expect(t.app.i18n.t('es', unknown.json().messageKey)).toContain('tipo de contenido');
    expect(t.app.i18n.t('en', unknown.json().messageKey)).toContain('content kind');
    expect(await sql("select 1 from content_items where key in ('bad', 'x')")).toEqual([]);
  });

  it('refuses a roll back once something newer is live, and steps out of order', async () => {
    const item = await newItem('stale', 'Old');
    const first = await publishSet('First', [item.draftVersionId]);
    const v2 = await ok('PUT', `/items/${item.id}/draft`, { content: { text: 'New' } });
    await publishSet('Second', [v2.id]);

    const stale = await call('POST', `/sets/${first.id}/roll-back`);
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ code: 'roll_back_stale' });
    expect(stale.json().message).toContain('Something newer has gone live');
    expect(t.app.i18n.t('es', stale.json().messageKey)).toContain('no se puede revertir');
    expect((await ok('GET', `/sets/${first.id}`)).state).toBe('published');
    expect((await ok('GET', `/items/${item.id}`)).liveVersionId).toBe(v2.id);

    const set = await ok('POST', '/sets', { kind: 'tips', title: 'Out of order' });
    expect((await call('POST', `/sets/${set.id}/submit`)).json().code).toBe('set_empty');
    expect((await call('POST', `/sets/${set.id}/publish`)).json()).toMatchObject({
      code: 'set_state',
      messageKey: 'content.errors.setState.drafting',
      details: { state: 'drafting' },
    });
    const notDraft = await call('POST', `/sets/${set.id}/versions`, { versionId: v2.id });
    expect(notDraft.json().code).toBe('version_not_addable');
    const v3 = await ok('PUT', `/items/${item.id}/draft`, { content: { text: 'Newer' } });
    await ok('POST', `/sets/${set.id}/versions`, { versionId: v3.id });
    await ok('POST', `/sets/${set.id}/versions`, { versionId: v3.id });
    const other = await ok('POST', '/sets', { kind: 'tips', title: 'Other' });
    const taken = await call('POST', `/sets/${other.id}/versions`, { versionId: v3.id });
    expect(taken.json().code).toBe('version_not_addable');
    await ok('DELETE', `/sets/${set.id}/versions/${v3.id}`);
    expect((await ok('GET', `/sets/${set.id}`)).versions).toEqual([]);
    expect((await ok('GET', `/items/${item.id}`)).draftVersionId).toBe(v3.id);

    // Two clicks on publish at once: one wins.
    await ok('POST', `/sets/${other.id}/versions`, { versionId: v3.id });
    await ok('POST', `/sets/${other.id}/submit`);
    const clicks = await Promise.all([
      call('POST', `/sets/${other.id}/publish`),
      call('POST', `/sets/${other.id}/publish`),
    ]);
    expect(clicks.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await reviews(other.id)).toHaveLength(1);
  });

  it('lists items by kind, language and key, and sets by state', async () => {
    await newItem('list-alpha');
    await newItem('list-beta');
    const keys = async (query: string) =>
      (await ok('GET', `/items?${query}`)).items.map((i: { key: string }) => i.key);
    expect(await keys('q=list-')).toEqual(['list-beta', 'list-alpha']);
    expect(await keys('q=ALPHA&kind=tip&locale=en')).toEqual(['list-alpha']);
    expect(await keys('q=list-&locale=es')).toEqual([]);
    expect(await keys('q=%25')).toEqual([]);
    const page = await ok('GET', '/items?q=list-&limit=1');
    expect(page.nextCursor).toBe(page.items[0].id);
    expect(await keys(`q=list-&cursor=${page.nextCursor}`)).toEqual(['list-alpha']);

    const drafting = await ok('GET', '/sets?state=drafting&limit=100');
    expect(drafting.items.length).toBeGreaterThan(0);
    expect(drafting.items.every((s: { state: string }) => s.state === 'drafting')).toBe(true);
  });

  it('lists an item in every language, the sets holding its versions, and drafts in no set', async () => {
    const source = await newItem('langs');
    await newItem('langs-other');
    const set = await publishSet('Langs', [source.draftVersionId]);
    const variant = await ok('POST', `/items/${source.id}/variants`, { locale: 'es' });
    const languages = await ok('GET', '/items?kind=tip&key=langs');
    expect(languages.items.map((i: { locale: string }) => i.locale)).toEqual(['es', 'en']);

    // The sets that hold one of the item's versions, each with its count.
    const v2 = await ok('PUT', `/items/${source.id}/draft`, { content: { text: 'Two' } });
    const next = await ok('POST', '/sets', { kind: 'tip', title: 'Langs again' });
    await ok('POST', `/sets/${next.id}/versions`, { versionId: v2.id });
    const holding = await ok('GET', `/sets?itemId=${source.id}`);
    expect(holding.items.map((s: { title: string }) => s.title)).toEqual(['Langs again', 'Langs']);
    expect(holding.items.map((s: { versionCount: number }) => s.versionCount)).toEqual([1, 1]);
    expect((await ok('GET', `/sets?itemId=${variant.id}`)).items).toEqual([]);
    const empty = await ok('POST', '/sets', { kind: 'tip', title: 'Empty' });
    const listed = await ok('GET', '/sets?limit=100');
    expect(listed.items.find((s: { id: string }) => s.id === empty.id).versionCount).toBe(0);
    expect(listed.items.find((s: { id: string }) => s.id === set.id).versionCount).toBe(1);

    // Drafts in no set: the variant's first draft, not the one now in a set.
    const free = await ok('GET', '/drafts?kind=tip&locale=es&limit=100');
    expect(free.items).toContainEqual({
      versionId: variant.draftVersionId,
      itemId: variant.id,
      kind: 'tip',
      key: 'langs',
      locale: 'es',
      versionNo: 1,
      editedByHand: false,
    });
    const all = await ok('GET', '/drafts?limit=100');
    const ids = all.items.map((d: { versionId: string }) => d.versionId);
    expect(ids).not.toContain(v2.id);
    expect(ids).toEqual([...ids].sort().reverse());
    expect((await ok('GET', '/drafts?kind=nothing')).items).toEqual([]);
    const page = await ok('GET', '/drafts?limit=1');
    expect(page.nextCursor).toBe(page.items[0].versionId);
  });

  it('audits publish and roll back', async () => {
    const item = await newItem('audited');
    const set = await publishSet('Audited', [item.draftVersionId]);
    await ok('POST', `/sets/${set.id}/roll-back`);
    const rows = await sql<{
      action: string;
      actor_id: string;
      result: string;
      object_type: string;
    }>(
      'select action, actor_id, result, object_type from audit_log where object_id = ? order by at, id',
      [set.id],
    );
    expect(rows.map((r) => r.action)).toEqual([
      'content.add_to_set',
      'content.submit_set',
      'content.publish_set',
      'content.roll_back_set',
    ]);
    expect(rows.at(-1)).toMatchObject({
      actor_id: MINIMAL.owner.id,
      result: 'ok',
      object_type: 'set',
    });
  });

  it('audits every write the Content screens make, as the operator', async () => {
    const item = await newItem('screens');
    const actions = async (objectId: string) =>
      (
        await sql<{ action: string; actor_id: string; result: string }>(
          'select action, actor_id, result from audit_log where object_id = ? order by at, id',
          [objectId],
        )
      ).map((r) => `${r.action} ${r.result} ${r.actor_id === MINIMAL.owner.id}`);
    await publishSet('Screens', [item.draftVersionId]);
    await ok('POST', `/items/${item.id}/variants`, { locale: 'es' });
    await ok('PUT', `/items/${item.id}/draft`, { content: { text: 'Edited' } });
    expect(await actions(item.id)).toEqual([
      'content.add_variant ok true',
      'content.save_draft ok true',
    ]);

    const draft = (await ok('GET', `/items/${item.id}`)).draftVersionId;
    const set = await ok('POST', '/sets', { kind: 'tip', title: 'Screens again' });
    await ok('POST', `/sets/${set.id}/versions`, { versionId: draft });
    await ok('DELETE', `/sets/${set.id}/versions/${draft}`);
    await ok('POST', `/sets/${set.id}/versions`, { versionId: draft });
    await ok('POST', `/sets/${set.id}/submit`);
    expect(await actions(set.id)).toEqual([
      'content.add_to_set ok true',
      'content.remove_from_set ok true',
      'content.add_to_set ok true',
      'content.submit_set ok true',
    ]);
    // Creating a set names no object in its path: the row records the action and who.
    const created = await sql<{ n: number }>(
      "select count(*)::int as n from audit_log where action = ? and actor_id = ? and result = 'ok'",
      ['content.create_set', MINIMAL.owner.id],
    );
    expect(created[0]?.n).toBeGreaterThan(0);
    // A refused save (content that doesn't fit) is a validation error, not a write: not recorded.
    await call('PUT', `/items/${item.id}/draft`, { content: { text: '' } });
    expect(await actions(item.id)).toHaveLength(2);
  });

  it('is for the Owner only', async () => {
    const item = await newItem('owners');
    const set = await ok('POST', '/sets', { kind: 'tips', title: 'Owners' });
    const requests: [Method, string, object?][] = [
      ['GET', '/items'],
      ['GET', `/items/${item.id}`],
      ['GET', `/items/${item.id}/versions/${item.draftVersionId}`],
      ['POST', '/items', { kind: 'tip', key: 'nope', locale: 'en', content: { text: 'x' } }],
      ['PUT', `/items/${item.id}/draft`, { content: { text: 'x' } }],
      ['GET', '/drafts'],
      ['GET', '/sets'],
      ['POST', '/sets', { kind: 'tips', title: 'Nope' }],
      ['GET', `/sets/${set.id}`],
      ['POST', `/sets/${set.id}/versions`, { versionId: item.draftVersionId }],
      ['DELETE', `/sets/${set.id}/versions/${item.draftVersionId}`],
      ['POST', `/sets/${set.id}/submit`],
      ['POST', `/sets/${set.id}/send-back`, { note: 'x' }],
      ['POST', `/sets/${set.id}/publish`],
      ['POST', `/sets/${set.id}/roll-back`],
    ];
    for (const [method, url, payload] of requests) {
      const refused = await call(method, url, payload, support);
      expect(refused.statusCode, `${method} ${url}`).toBe(403);
      expect((await call(method, url, payload, {})).statusCode).toBe(401);
    }
    expect((await ok('GET', `/sets/${set.id}`)).versions).toEqual([]);
  });
});
