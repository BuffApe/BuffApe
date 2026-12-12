// @vitest-environment node
// CT21: an old path redirects; a person's redirect works, in one hop, clears the page it covers,
// and is refused when it would loop, chain, leave the site, start where a live page is, or start
// where no page is served.

import { actAs, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { publishRecord } from '../records/publish.ts';
import { updateRecord } from '../records/write.ts';
import { createApp, live, owner, visit } from './test-app.ts';

describe('redirects', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createApp();
    await live(t, 'doc', '/docs/start');
    await live(t, 'doc', '/docs/other');
  });
  afterAll(() => t?.close());

  const change = (body: object) =>
    t.server.inject({
      method: 'POST',
      url: '/v1/admin/ext/publish/redirects',
      headers: actAs(owner),
      payload: { locale: 'en', ...body },
    });
  const add = (from: string, to: string, locale = 'en') => change({ locale, add: [{ from, to }] });
  const where = async (url: string) => {
    const res = await visit(t, url);
    return [res.statusCode, res.headers.location ?? null];
  };

  it('answers an old path with the record’s new one', async () => {
    const ctx = t.app.ctx({ actor: owner });
    const id = await live(t, 'doc', '/docs/before');
    const moved = await updateRecord(ctx, id, {
      content: { path: '/docs/after' },
      baseVersionId: null,
      revision: null,
    });
    await publishRecord(ctx, id, {
      versionId: moved.versionId,
      revision: moved.revision as string,
    });
    expect(await where('/docs/before')).toEqual([301, '/docs/after']);
  });

  it('adds a redirect, lists it, and removes it', async () => {
    const res = await add('/docs/old-guide', '/docs/start');
    expect(res.statusCode).toBe(200);
    expect(res.json().redirects).toContainEqual({
      from: '/docs/old-guide',
      to: '/docs/start',
      record: null,
    });
    expect(res.json().redirects).toContainEqual({
      from: '/docs/before',
      to: '/docs/after',
      record: expect.any(String),
    });
    expect(await where('/docs/old-guide')).toEqual([301, '/docs/start']);
    await change({ remove: ['/docs/old-guide'] });
    expect(await where('/docs/old-guide')).toEqual([404, null]);
  });

  it('works in another language, and clears the page it now covers', async () => {
    // Spanish has no version of /docs/other: the English renders in place, and is kept.
    expect((await visit(t, '/es/docs/other')).statusCode).toBe(200);
    expect((await add('/docs/other', '/docs/start', 'es')).statusCode).toBe(200);
    expect(await where('/es/docs/other')).toEqual([301, '/es/docs/start']);
    expect(await where('/docs/other')).toEqual([200, null]);
  });

  it('follows a record that moved away from its target, in one hop', async () => {
    const ctx = t.app.ctx({ actor: owner });
    const id = await live(t, 'doc', '/docs/movable');
    expect((await add('/docs/link', '/docs/movable')).statusCode).toBe(200);
    const moved = await updateRecord(ctx, id, {
      content: { path: '/docs/moved' },
      baseVersionId: null,
      revision: null,
    });
    await publishRecord(ctx, id, {
      versionId: moved.versionId,
      revision: moved.revision as string,
    });
    expect(await where('/docs/link')).toEqual([301, '/docs/moved']);
  });

  it('refuses a loop, a chain, an outside target, a live page and an unserved start', async () => {
    const code = async (from: string, to: string) => (await add(from, to)).json().code;
    expect(await code('/docs/a', '/docs/a')).toBe('redirect_loop');
    expect((await add('/docs/a', '/docs/b')).statusCode).toBe(200);
    // b → c would make a → b → c; c → a would make c → a → b; b → a loops.
    expect(await code('/docs/b', '/docs/c')).toBe('redirect_loop');
    expect(await code('/docs/c', '/docs/a')).toBe('redirect_loop');
    expect(await code('/docs/b', '/docs/a')).toBe('redirect_loop');
    // A move's old path counts too: no chain through it.
    expect(await code('/docs/x', '/docs/before')).toBe('redirect_loop');
    for (const to of [
      'https://evil.example/x',
      '//evil.example/x',
      '/\\evil.example',
      'javascript:alert(1)',
      '/docs/start?next=https://evil.example',
      '/docs/../v1/health',
      'docs/start',
      '/docs/Start',
      '/v1/health',
    ]) {
      expect(await code('/docs/out', to), to).toBe('redirect_outside');
    }
    expect(await code('/docs/start', '/docs/other')).toBe('redirect_live');
    expect(await code('/nowhere/old', '/docs/start')).toBe('redirect_unserved');
    expect((await change({ locale: 'fr', add: [] })).json().code).toBe('redirect_unserved');
    // Nothing refused was kept.
    expect(await where('/docs/out')).toEqual([404, null]);
    expect(await where('/docs/b')).toEqual([404, null]);
  });

  it('is an editor’s: a writer is refused', async () => {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/ext/publish/redirects',
      headers: actAs({ kind: 'operator', id: owner.id, roles: ['writer'] }),
      payload: { locale: 'en', add: [] },
    });
    expect(res.statusCode).toBe(403);
  });
});
