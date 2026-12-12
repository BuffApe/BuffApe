// @vitest-environment node
// The admin's routes for the editor, history and media (CT10-CT12), as people call them: a writer
// saves what the editor made with its revision, sees a stale save and a refused block, previews,
// and asks; an editor publishes; history lists, compares and restores; the media library adds,
// describes, lists where a file is used, and refuses removal while it is.
import type { SavedBlock } from '@buffcore/contracts/content';
import { actAs, type TestApp } from '@buffcore/modules/testing';
import type { Actor } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { coreBlocks } from '../blocks/core/index.ts';
import { createApp, makeUpload } from '../media/testing.ts';
import { toBlocks, toDoc } from './editor/convert.ts';
import { jsonSchema } from './editor/preview.ts';

const as = (id: string, roles: string[]): Actor => ({ kind: 'operator', id, roles });
const writer = as('01900000-0000-7000-8000-0000000000a1', ['writer']);
const editor = as('01900000-0000-7000-8000-0000000000a2', ['editor']);
const member: Actor = { kind: 'member', id: '01900000-0000-7000-8000-0000000000a3' };
const RECORDS = '/v1/admin/ext/publish/records';
const MEDIA = '/v1/admin/ext/publish/media';
const defs = new Map(coreBlocks.map((d) => [d.type, d]));

let t: TestApp;
beforeAll(async () => {
  t = await createApp();
});
afterAll(() => t?.close());

const call = (actor: Actor, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
  t.server.inject({ method, url, headers: actAs(actor), ...(payload ? { payload } : {}) });
const para = (text: string): SavedBlock => ({ type: 'paragraph', version: 1, settings: { text } });

/** A writer's new doc; its draft's version and revision as read now. */
async function newDoc(path: string, body: SavedBlock[] = [para('First.')]) {
  const made = await call(writer, 'POST', RECORDS, {
    kind: 'doc',
    locale: 'en',
    content: { title: `Title of ${path}`, path, fields: {}, body },
  });
  expect(made.statusCode).toBe(200);
  return made.json().itemId as string;
}
const seen = async (itemId: string) => {
  const r = (await call(writer, 'GET', `${RECORDS}/${itemId}`)).json();
  return { versionId: r.draftVersionId as string, revision: r.revision as string };
};
/** Save what the editor holds, through the converter, as the draft the writer opened. */
const save = (
  itemId: string,
  opened: { versionId: string; revision: string },
  body: SavedBlock[],
) =>
  call(writer, 'PUT', `${RECORDS}/${itemId}`, {
    baseVersionId: opened.versionId,
    revision: opened.revision,
    content: { body: toBlocks(toDoc(body, defs)) },
  });

describe('the editor', () => {
  it('saves with the revision it opened; a save from an older one is stale', async () => {
    const itemId = await newDoc('/docs/saved');
    const opened = await seen(itemId);
    const heading: SavedBlock = { type: 'heading', version: 1, settings: { level: 2, text: 'Hi' } };
    const first = await save(itemId, opened, [heading, para('Second.')]);
    expect(first.statusCode).toBe(200);
    expect(first.json().content.body).toEqual([heading, para('Second.')]);
    const stale = await save(itemId, opened, [para('Lost?')]);
    expect(stale.json()).toMatchObject({ code: 'draft_stale' });
    expect(stale.statusCode).toBe(409);
  });

  it('refuses a block this release lacks, naming where it is', async () => {
    const itemId = await newDoc('/docs/refused');
    const missing: SavedBlock = { type: 'pricing', version: 1, settings: {} };
    const refused = await save(itemId, await seen(itemId), [para('Ok.'), missing]);
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({
      code: 'unknown_type',
      details: { issues: [{ path: 'body/content/body/1/type' }] },
    });
  });

  it('tells the editor this release’s kinds and blocks, with each settings form', async () => {
    const setup = (await call(writer, 'GET', '/v1/admin/ext/publish/editor')).json();
    expect(setup.kinds.map((k: { kind: string }) => k.kind)).toContain('doc');
    const heading = setup.blocks.find((b: { type: string }) => b.type === 'heading');
    expect(heading).toMatchObject({
      version: 1,
      labelKey: 'publish.blocks.heading',
      groupKey: null,
    });
    expect(heading.settings.properties).toHaveProperty('level');
    expect((await call(member, 'GET', '/v1/admin/ext/publish/editor')).statusCode).toBe(403);
    const custom = { type: 'x', version: 1, settings: z.object({ at: z.custom<Date>() }) };
    expect(jsonSchema(custom)).toBeNull();
  });
  it('previews the draft for a writer, never for a member, never a missing record', async () => {
    const itemId = await newDoc('/docs/previewed', [para('Draft words.')]);
    const preview = await call(writer, 'GET', `${RECORDS}/${itemId}/preview`);
    expect(preview.statusCode).toBe(200);
    const { html } = preview.json();
    expect(html).toContain('class="pp-preview"');
    expect(html).toContain('Draft words.');
    expect(html).toContain(`content="script-src 'none'"`);
    expect((await call(member, 'GET', `${RECORDS}/${itemId}/preview`)).statusCode).toBe(403);
    const gone = `${RECORDS}/01900000-0000-7000-8000-0000000000ff/preview`;
    expect((await call(writer, 'GET', gone)).statusCode).toBe(404);
  });

  it('lets a writer ask, and only an editor publish and schedule', async () => {
    const itemId = await newDoc('/docs/roles');
    const draft = await seen(itemId);
    expect((await call(writer, 'POST', `${RECORDS}/${itemId}/publish`, draft)).statusCode).toBe(
      403,
    );
    const at = new Date(Date.now() + 3_600_000).toISOString();
    const schedule = { ...draft, publishAt: at };
    const path = `${RECORDS}/${itemId}/schedule`;
    expect((await call(writer, 'POST', path, schedule)).statusCode).toBe(403);
    const asked = await call(writer, 'POST', `${RECORDS}/${itemId}/request-publish`, draft);
    expect(asked.statusCode).toBe(200);
    expect((await call(editor, 'POST', path, schedule)).json()).toMatchObject({
      status: 'scheduled',
    });
    const published = await call(editor, 'POST', `${RECORDS}/${itemId}/publish`, draft);
    expect(published.json()).toMatchObject({ status: 'published' });
  });
});

describe('history', () => {
  it('lists versions, reads one, and restores it with the revision', async () => {
    const itemId = await newDoc('/docs/history', [para('Old words.')]);
    const first = await seen(itemId);
    await call(editor, 'POST', `${RECORDS}/${itemId}/publish`, first);
    await save(itemId, await seen(itemId), [para('New words.')]);
    const list = (await call(writer, 'GET', `${RECORDS}/${itemId}/versions`)).json();
    expect(list.items.map((v: { state: string }) => v.state)).toEqual(['draft', 'live']);
    expect(list.items[0].changes.blocks).toEqual({ added: 0, removed: 0, changed: 1 });
    const old = await call(writer, 'GET', `${RECORDS}/${itemId}/versions/${first.versionId}`);
    expect(old.json().content.body).toEqual([para('Old words.')]);

    const restore = `${RECORDS}/${itemId}/restore`;
    const now = await seen(itemId);
    const ask = { versionId: first.versionId, revision: now.revision };
    expect((await call(writer, 'POST', restore, ask)).json()).toMatchObject({
      code: 'draft_would_be_replaced',
    });
    const stale = { ...ask, revision: first.revision, replaceDraft: true };
    expect((await call(writer, 'POST', restore, stale)).json()).toMatchObject({
      code: 'draft_stale',
    });
    const done = await call(writer, 'POST', restore, { ...ask, replaceDraft: true });
    expect(done.statusCode).toBe(200);
    expect((await call(writer, 'GET', `${RECORDS}/${itemId}`)).json().content.body).toEqual([
      para('Old words.'),
    ]);
    expect((await call(member, 'GET', `${RECORDS}/${itemId}/versions`)).statusCode).toBe(403);
  });
});

describe('the media library', () => {
  it('adds, describes, shows where it is used, and refuses removal while in use', async () => {
    const uploadId = await makeUpload(t);
    const added = await call(writer, 'POST', MEDIA, { uploadId, alt: '' });
    expect(added.json()).toMatchObject({ uploadId, alt: '', usedBy: { count: 0 } });
    const missing = (await call(writer, 'GET', `${MEDIA}?missingAlt=true`)).json();
    expect(missing.items.map((m: { uploadId: string }) => m.uploadId)).toContain(uploadId);

    const alt = await call(writer, 'PUT', `${MEDIA}/${uploadId}/alt`, { alt: 'The console' });
    expect(alt.json()).toMatchObject({ alt: 'The console', decorative: false });
    const image: SavedBlock = { type: 'image', version: 1, settings: { uploadId, alt: 'Here' } };
    const itemId = await newDoc('/docs/pictured', [image]);
    const listed = (await call(writer, 'GET', MEDIA)).json();
    const row = listed.items.find((m: { uploadId: string }) => m.uploadId === uploadId);
    expect(row.usedBy).toMatchObject({ count: 1, records: [{ itemId, versions: ['draft'] }] });

    const remove = `${MEDIA}/${uploadId}/remove`;
    expect((await call(writer, 'POST', remove, {})).statusCode).toBe(403);
    const inUse = await call(editor, 'POST', remove, {});
    expect(inUse.json()).toMatchObject({
      code: 'media_in_use',
      details: { records: [{ itemId }] },
    });
    await save(itemId, await seen(itemId), [para('No picture now.')]);
    expect((await call(editor, 'POST', remove, {})).json()).toEqual({ ok: true });
  });
});
