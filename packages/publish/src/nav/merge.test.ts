// @vitest-environment node
// A piece's generated menu wins its key over a stored one: the render test product's source (added
// after publish, as a piece is) gives `top`, `docs` and `footer`; a stored `top` stays unseen.

import { actAs, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { sourcesOf } from '../render/sources.ts';
import { createApp, owner } from '../render/test-app.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createApp();
});
afterAll(() => t?.close());

const save = (key: string, label: string) =>
  t.server.inject({
    method: 'PUT',
    url: '/v1/admin/ext/publish/navigation',
    headers: actAs(owner),
    payload: { key, locale: 'en', revision: null, navigation: { links: [{ label, href: '/x' }] } },
  });

it('lets a later source’s menu win its key', async () => {
  expect((await save('top', 'Stored')).statusCode).toBe(200);
  const menus = await sourcesOf(t.app).menus(t.app.ctx({ actor: owner }), 'en', 'site');
  expect(menus.top?.links.map((l) => l.label)).toEqual(['Blog']);
});
