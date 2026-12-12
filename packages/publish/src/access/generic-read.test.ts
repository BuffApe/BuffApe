// @vitest-environment node
// Content's generic reads give a record's body at this release's block versions, as the records'
// own read does: the published read (`get_published_item`, its MCP tool too) and a version's read.
// Nothing is written: the stored body stays at the old versions.

import { actAs, member, owner, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { bodyOf, createApp, currentNote, oldNote, para, seed } from '../check/testing.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createApp();
});
afterAll(() => t?.close());

it('reads an old-version record body upgraded, through content’s published read', async () => {
  const made = await seed(t, '/docs/generic', [para('p'), oldNote('Old')], { publish: true });
  const read = await t.server.inject({
    method: 'GET',
    url: '/v1/content/doc/docs.generic',
    headers: actAs(member),
  });
  expect(read.statusCode).toBe(200);
  expect(read.json().content.body).toEqual([para('p'), currentNote('Old')]);
  expect(await bodyOf(t, made.versionId)).toEqual([para('p'), oldNote('Old')]);
});

it('reads an old-version record body upgraded, through content’s version read', async () => {
  const made = await seed(t, '/docs/version', [oldNote('Kept')]);
  const read = await t.server.inject({
    method: 'GET',
    url: `/v1/admin/content/items/${made.itemId}/versions/${made.versionId}`,
    headers: actAs(owner),
  });
  expect(read.statusCode).toBe(200);
  expect(read.json().content.body).toEqual([currentNote('Kept')]);
  expect(await bodyOf(t, made.versionId)).toEqual([oldNote('Kept')]);
});
