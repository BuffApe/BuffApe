// @vitest-environment node
// CT13: a menu saved in the admin shows in the public frame, and a rename refreshes the kept page;
// a record link shows the record's path in each language (in place from the default language when
// it has none there) and leaves the menu when the record goes down, on pages of any kind; a stale
// save is refused; only safe targets are taken; a language without a menu shows the default one.

import { actAs, drainJobs, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pageStore } from '../cache/cache.ts';
import { publishRecord, unpublishRecord } from '../records/publish.ts';
import { createApp, draft, live, owner, visit } from '../seo/test-app.ts';
import { navJobs } from './clear.ts';

const URL = '/v1/admin/ext/publish/navigation';

describe('navigation', () => {
  let t: TestApp;
  let start: string;
  let other: string;
  beforeAll(async () => {
    t = await createApp();
    start = await live(t, 'doc', '/docs/start', { title: 'Start' });
    await live(t, 'doc', '/docs/inicio', { locale: 'es', sourceItemId: start, title: 'Inicio' });
    other = await live(t, 'doc', '/docs/other', { title: 'Other' });
    await live(t, 'page', '/about/team');
  });
  afterAll(() => t?.close());

  const save = (body: object, roles = ['owner']) =>
    t.server.inject({
      method: 'PUT',
      url: URL,
      headers: actAs({ ...owner, roles }),
      payload: { key: 'top', locale: 'en', revision: null, ...body },
    });
  const read = async (locale = 'en') =>
    (
      await t.server.inject({
        method: 'GET',
        url: `${URL}?locale=${locale}`,
        headers: actAs(owner),
      })
    ).json();
  const kept = async (locale: string, path: string) =>
    (await pageStore(t.app).get(`page:${locale}:${path}`)).entry;
  const html = async (url: string) => (await visit(t, url)).body;

  let top: string;

  it('shows a saved menu in the frame, and a rename on the kept page', async () => {
    const res = await save({
      navigation: {
        links: [
          { label: 'Guides', itemId: start },
          { label: 'Status', href: 'https://status.example.com' },
          { label: '<b>Bold</b>', href: '/blog' },
        ],
      },
    });
    expect(res.statusCode).toBe(200);
    top = res.json().revision;
    expect(top).toMatch(/^[0-9a-f]{32}$/);
    const page = await html('/about/team');
    expect(page).toContain('href="/docs/start"');
    expect(page).toContain('>Guides</a>');
    expect(page).toContain('href="https://status.example.com"');
    expect(page).toContain('&lt;b&gt;Bold&lt;/b&gt;');
    expect(page).not.toContain('<b>Bold');
    expect((await kept('en', '/about/team'))?.html).toContain('Guides');

    const renamed = await save({
      revision: top,
      navigation: { links: [{ label: 'Handbook', itemId: start }] },
    });
    expect(renamed.statusCode).toBe(200);
    top = renamed.json().revision;
    expect(await kept('en', '/about/team')).toBeNull();
    const after = await html('/about/team');
    expect(after).toContain('>Handbook</a>');
    expect(after).not.toContain('Guides');
  });

  it('refuses a save over another one it didn’t see', async () => {
    const stale = await save({ revision: '0'.repeat(32), navigation: { links: [] } });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe('menu_stale');
    // A first save where a menu is already saved is stale too.
    expect((await save({ navigation: { links: [] } })).json().code).toBe('menu_stale');
    expect(await html('/about/team')).toContain('Handbook');
  });

  it('shows a record at its path in each language, in place when it has none there', async () => {
    const res = await save({
      revision: top,
      navigation: {
        links: [
          { label: 'Handbook', itemId: start },
          { label: 'Other', itemId: other },
          { label: 'Team', href: '/about/team' },
        ],
      },
    });
    top = res.json().revision;
    // Spanish has no menu of its own: the English one, each record at its Spanish path.
    const page = await html('/es/about/team');
    expect(page).toContain('href="/es/docs/inicio"');
    expect(page).toMatch(/href="\/es\/docs\/other"\s+translate="no" lang="en" dir="ltr"/);
    const nav = await read('es');
    expect(nav).toMatchObject({ locale: 'es', fallback: 'en', locales: ['en', 'es'] });
    expect(nav.menus).toEqual([expect.objectContaining({ key: 'top', locale: 'en' })]);
    expect(nav.targets).toEqual([
      { itemId: start, title: 'Inicio', href: '/es/docs/inicio' },
      { itemId: other, title: 'Other', href: '/es/docs/other', locale: 'en' },
    ]);
  });

  it('shows a language’s own menu once it has one', async () => {
    const res = await save({
      locale: 'es',
      navigation: { links: [{ label: 'Guía', itemId: start }] },
    });
    expect(res.statusCode).toBe(200);
    const page = await html('/es/about/team');
    expect(page).toContain('>Guía</a>');
    expect(page).not.toContain('Handbook');
    expect((await read('es')).menus.map((m: { locale: string }) => m.locale)).toEqual(['en', 'es']);
  });

  it('leaves a record out once it goes down, on pages of every kind', async () => {
    expect(await html('/about/team')).toContain('href="/docs/other"');
    expect((await kept('en', '/about/team'))?.html).toContain('href="/docs/other"');
    await unpublishRecord(t.app.ctx({ actor: owner }), other);
    await drainJobs(t.app);
    expect(await kept('en', '/about/team')).toBeNull();
    const page = await html('/about/team');
    expect(page).not.toContain('/docs/other');
    expect(page).toContain('>Handbook</a>');
    expect((await read()).targets).toContainEqual({ itemId: other, title: null, href: null });
  });

  it('takes only safe targets and real pages, at most 50 flat links, in the menus drawn', async () => {
    const answer = async (links: unknown[], more: object = {}) =>
      save({ revision: top, navigation: { links, ...more } });
    const refused = async (links: unknown[], more: object = {}) =>
      (await answer(links, more)).statusCode;
    for (const href of [
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      '//evil.example',
      'data:text/html,hi',
      '/a b',
      'ftp://files.example',
      'https://user:secret@evil.example',
      'https://user@evil.example',
    ])
      expect(await refused([{ label: 'X', href }]), href).toBe(400);
    expect(await refused([{ label: 'X' }])).toBe(400);
    expect(await refused([{ label: 'X', href: '/a', itemId: start }])).toBe(400);
    expect(
      await refused([{ label: 'X', href: '/a', children: [{ label: 'Y', href: '/b' }] }]),
    ).toBe(400);
    expect(await refused(Array.from({ length: 51 }, () => ({ label: 'L', href: '/a' })))).toBe(400);
    // Control characters are refused at the edge: a 400, never a 500.
    for (const label of ['a\u0000b', 'a\u001fb', 'a\u007fb'])
      expect(await refused([{ label, href: '/a' }]), label).toBe(400);
    expect(await refused([{ label: 'X', href: '/a\u0000' }])).toBe(400);
    expect(await refused([], { banner: { text: 'Hi\u0000' } })).toBe(400);
    // A record that doesn't exist, or content that isn't a page.
    const gone = await answer([{ label: 'X', itemId: '01900000-0000-7000-8000-00000000dead' }]);
    expect(gone.statusCode).toBe(400);
    expect(gone.json().code).toBe('menu_target');
    expect(gone.json().details.itemIds).toEqual(['01900000-0000-7000-8000-00000000dead']);
    // Only the menus the frame draws.
    expect((await save({ key: 'aside', navigation: { links: [] } })).statusCode).toBe(400);
    expect(
      await refused([], { banner: { text: 'Hi', link: { label: 'Go', href: 'javascript:x' } } }),
    ).toBe(400);
    expect((await save({ locale: 'fr', navigation: { links: [] } })).json().code).toBe(
      'menu_locale',
    );
    expect(
      (await t.server.inject({ method: 'GET', url: `${URL}?locale=fr`, headers: actAs(owner) }))
        .statusCode,
    ).toBe(400);
  });

  it('shows the top menu’s banner', async () => {
    const res = await save({
      revision: top,
      navigation: {
        links: [{ label: 'Handbook', itemId: start }],
        banner: { text: 'Version 2 is out.', link: { label: 'Read', href: '/docs/start' } },
      },
    });
    expect(res.statusCode).toBe(200);
    top = res.json().revision;
    expect(await html('/about/team')).toContain('Version 2 is out.');
  });

  it('clears pages when a linked record changes, and only then', async () => {
    const run = async (name: string, id: string | null, props: object = {}) => {
      await html('/about/team');
      expect(await kept('en', '/about/team')).not.toBeNull();
      const job = navJobs.find((j) => j.on === name);
      await job?.run(
        { id, name, at: '', subject: id ? { type: 'record', id } : null, props: { ...props } },
        t.app.ctx({ actor: owner }),
      );
      return (await kept('en', '/about/team')) === null;
    };
    const team = (await read()).menus.length;
    expect(team).toBeGreaterThan(0);
    // Its Spanish variant changed: the group is linked.
    const es = (
      await t.server.inject({
        method: 'GET',
        url: '/v1/admin/ext/publish/records?locale=es&kind=doc',
        headers: actAs(owner),
      })
    ).json().items[0].itemId;
    expect(await run('content_published', es, { first: true })).toBe(true);
    expect(await run('content_published', start, { moved: true })).toBe(true);
    // A publish in place changes no menu.
    expect(await run('content_published', start)).toBe(false);
    expect(await run('content_rolled_back', start)).toBe(true);
    // An unlinked record, a gone one, and no subject.
    const loose = await live(t, 'doc', '/docs/loose');
    expect(await run('content_published', loose, { moved: true })).toBe(false);
    expect(await run('content_unpublished', '01900000-0000-7000-8000-00000000dead')).toBe(true);
    expect(await run('content_deleted', loose)).toBe(true);
    expect(await run('content_unpublished', null)).toBe(false);
  });

  it('publishes a record again into the menu', async () => {
    const ctx = t.app.ctx({ actor: owner });
    const next = await draft(t, 'doc', '/docs/again');
    await publishRecord(ctx, next.itemId, {
      versionId: next.versionId,
      revision: next.revision as string,
    });
    const res = await save({
      revision: top,
      navigation: { links: [{ label: 'Again', itemId: next.itemId }] },
    });
    expect(res.statusCode).toBe(200);
    expect(await html('/about/team')).toContain('href="/docs/again"');
  });
});
