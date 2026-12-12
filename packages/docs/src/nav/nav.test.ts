// @vitest-environment node
// Docs navigation end to end: a docs site with 2 tabs, 3 groups and 8 pages, in English and in
// Spanish with one page untranslated, and Arabic (right to left) with none. Each page shows the
// right tabs, sidebar, "On this page" and previous and next; drafts and scheduled docs never show;
// a new doc, a rename and an unpublish reach every language's kept pages at once; the menu takes
// one query.

import type { SavedBlock } from '@buffcore/contracts/content';
import type { TestApp } from '@buffcore/modules/testing';
import {
  createRecord,
  publishRecord,
  scheduleRecord,
  unpublishRecord,
  updateRecord,
} from '@buffcore/publish';
import { drainJobs } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DOC_KIND } from '../kind/index.ts';
import { block, createApp, owner } from '../test-app.ts';
import { docsMenus, liveDocs } from './source.ts';

const heading = (level: number, text: string) => block('heading', { level, text });
const body: SavedBlock[] = [
  heading(2, 'Before you start'),
  block('paragraph', { text: 'Read this first.' }),
  heading(3, 'Accounts'),
  heading(4, 'Too deep'),
  heading(2, 'Next steps'),
];

interface Doc {
  path: string;
  title: string;
  group?: string;
  order?: number;
}

/** The site: home tab (Guides) with two groups, the API tab with one; listed out of order. */
const DOCS: Doc[] = [
  { path: '/docs/export', title: 'Export your data', group: 'Connect', order: 4 },
  { path: '/docs', title: 'Guides', group: 'Get started', order: 0 },
  { path: '/docs/invite', title: 'Invite your team', group: 'Get started', order: 2 },
  { path: '/docs/install', title: 'Install the CLI', group: 'Get started', order: 1 },
  { path: '/docs/webhooks', title: 'Webhooks', group: 'Connect', order: 3 },
  { path: '/docs/api/keys', title: 'Keys', group: 'Reference', order: 1 },
  { path: '/docs/api', title: 'API', group: 'Reference', order: 0 },
  { path: '/docs/api/errors', title: 'Errors', group: 'Reference' },
];

/** Spanish has every page but "Invite your team", some at their own paths. */
const SPANISH: Record<string, Doc> = {
  '/docs': { path: '/docs', title: 'Guías', group: 'Empezar', order: 0 },
  '/docs/install': { path: '/docs/instalar', title: 'Instalar la CLI', group: 'Empezar', order: 1 },
  '/docs/webhooks': { path: '/docs/webhooks', title: 'Webhooks ES', group: 'Conectar', order: 3 },
  '/docs/export': { path: '/docs/exportar', title: 'Exportar datos', group: 'Conectar', order: 4 },
  '/docs/api': { path: '/docs/api', title: 'API ES', group: 'Referencia', order: 0 },
  '/docs/api/keys': { path: '/docs/api/claves', title: 'Claves', group: 'Referencia', order: 1 },
  '/docs/api/errors': { path: '/docs/api/errores', title: 'Errores', group: 'Referencia' },
};

/** The sidebar (wide), as lines: `# group` and `label href`, a fallback marked `[en]`. */
function sidebarOf(page: string): string[] {
  const aside = page.match(/<aside class="pp-side pp-only-wide">(.*?)<\/aside>/)?.[1] ?? '';
  return [...aside.matchAll(/<p class="pp-label"[^>]*>(.*?)<\/p>|<a ([^>]*)>(.*?)<\/a>/g)].map(
    (m) => {
      if (m[1]) return `# ${m[1]}`;
      const attrs = m[2] as string;
      const href = attrs.match(/href="([^"]*)"/)?.[1];
      const lang = attrs.match(/ lang="(\w+)"/)?.[1];
      const on = attrs.includes('aria-current="page"') ? ' *' : '';
      return `${m[3]} ${href}${lang ? ` [${lang}]` : ''}${on}`;
    },
  );
}

const tabsOf = (page: string) =>
  [
    ...(page.match(/<nav class="pp-tabs"[^>]*>(.*?)<\/nav>/)?.[1] ?? '').matchAll(
      /<a ([^>]*)>(.*?)<\/a>/g,
    ),
  ].map(
    (m) =>
      `${m[2]} ${m[1]?.match(/href="([^"]*)"/)?.[1]}${m[1]?.includes('aria-current') ? ' *' : ''}`,
  );

const pagerOf = (page: string) =>
  [...page.matchAll(/<a href="([^"]*)" rel="(prev|next)">.*?<strong[^>]*>(.*?)<\/strong>/g)].map(
    (m) => `${m[2]} ${m[3]} ${m[1]}`,
  );

describe('docs navigation', () => {
  let t: TestApp;
  const get = async (url: string) => {
    const res = await t.server.inject({ method: 'GET', url });
    expect(res.statusCode, url).toBe(200);
    return res.body;
  };
  const ctx = () => t.app.ctx({ actor: owner });
  const save = (doc: Doc, locale: string, sourceItemId?: string) =>
    createRecord(ctx(), {
      kind: DOC_KIND,
      locale,
      ...(sourceItemId ? { sourceItemId } : {}),
      content: {
        title: doc.title,
        path: doc.path,
        fields: {
          ...(doc.group ? { group: doc.group } : {}),
          ...(doc.order === undefined ? {} : { order: doc.order }),
        },
        body,
      },
    });
  const publish = async (doc: Doc, locale = 'en', sourceItemId?: string) => {
    const made = await save(doc, locale, sourceItemId);
    await publishRecord(ctx(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
    });
    return made.itemId;
  };

  beforeAll(async () => {
    t = await createApp();
    for (const doc of DOCS) {
      const id = await publish(doc);
      const spanish = SPANISH[doc.path];
      if (spanish) await publish(spanish, 'es', id);
    }
    // A draft, and a doc scheduled for tomorrow: neither is live.
    await save({ path: '/docs/draft', title: 'Draft doc', group: 'Get started' }, 'en');
    const later = await save({ path: '/docs/later', title: 'Later doc', group: 'Connect' }, 'en');
    await scheduleRecord(ctx(), later.itemId, {
      versionId: later.versionId,
      revision: later.revision as string,
      publishAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    await drainJobs(t.app);
  });
  afterAll(() => t?.close());

  it('shows the home tab’s sidebar, in groups and order, with this page marked', async () => {
    const page = await get('/docs/install');
    expect(tabsOf(page)).toEqual(['Guides /docs *', 'API /docs/api']);
    expect(sidebarOf(page)).toEqual([
      '# Get started',
      'Guides /docs',
      'Install the CLI /docs/install *',
      'Invite your team /docs/invite',
      '# Connect',
      'Webhooks /docs/webhooks',
      'Export your data /docs/export',
    ]);
    expect(pagerOf(page)).toEqual(['prev Guides /docs', 'next Invite your team /docs/invite']);
    // The open tab's name over the title; the phone's sidebar folds into <details>, no script but
    // search's own (CT24).
    expect(page).toContain(
      '<p class="pp-label" translate="no">Guides</p><div class="pp-head-row"><h1',
    );
    expect(page).toMatch(/<details class="pp-side pp-only-phone"><summary>Menu<\/summary><nav/);
    const runnable = page.replace(/<script type="application\/ld\+json">[^<]*<\/script>/g, '');
    expect(runnable.match(/<script[^>]*>/gi)).toEqual([
      expect.stringMatching(/^<script src="\/docs\/search\.js" defer /),
    ]);
    // Another source's menus are merged with the docs menu: the footer stays; the generated
    // `docs` menu wins over a stored one.
    expect(page).not.toContain('Stored tab');
    expect(page).toMatch(/<footer class="pp-foot">.*href="\/status"/);
  });

  it('builds "On this page" from levels 2 and 3, with the headings’ anchors', async () => {
    const page = await get('/docs/install');
    const toc = page.match(/<aside class="pp-toc pp-only-wide">(.*?)<\/aside>/)?.[1] ?? '';
    expect([...toc.matchAll(/href="#([^"]+)"[^>]*>(.*?)</g)].map((m) => `${m[1]} ${m[2]}`)).toEqual(
      ['before-you-start Before you start', 'accounts Accounts', 'next-steps Next steps'],
    );
    expect(page).toContain('<h2 id="before-you-start">Before you start</h2>');
    expect(page).toContain('<h3 id="accounts">Accounts</h3>');
    expect(page).toMatch(/<details class="pp-toc pp-only-phone"><summary>On this page/);
  });

  it('keeps previous and next within the tab', async () => {
    expect(pagerOf(await get('/docs'))).toEqual(['next Install the CLI /docs/install']);
    expect(pagerOf(await get('/docs/export'))).toEqual(['prev Webhooks /docs/webhooks']);
    const api = await get('/docs/api/keys');
    expect(tabsOf(api)).toEqual(['Guides /docs', 'API /docs/api *']);
    expect(sidebarOf(api)).toEqual([
      '# Reference',
      'API /docs/api',
      'Keys /docs/api/keys *',
      'Errors /docs/api/errors',
    ]);
    expect(pagerOf(api)).toEqual(['prev API /docs/api', 'next Errors /docs/api/errors']);
    expect(pagerOf(await get('/docs/api/errors'))).toEqual(['prev Keys /docs/api/keys']);
  });

  it('shows the Spanish sidebar, the untranslated page in English, marked, in its place', async () => {
    const page = await get('/es/docs/instalar');
    expect(tabsOf(page)).toEqual(['Guías /es/docs *', 'API ES /es/docs/api']);
    expect(sidebarOf(page)).toEqual([
      '# Empezar',
      'Guías /es/docs',
      'Instalar la CLI /es/docs/instalar *',
      'Invite your team /es/docs/invite [en]',
      '# Conectar',
      'Webhooks ES /es/docs/webhooks',
      'Exportar datos /es/docs/exportar',
    ]);
    expect(pagerOf(page)).toContain('next Invite your team /es/docs/invite');
    expect(page).toContain('lang="en" dir="ltr">Invite your team</strong>');
    // The untranslated page itself, shown in place: marked as here in the Spanish sidebar.
    const missing = await get('/es/docs/invite');
    expect(missing).toContain('role="note"');
    expect(sidebarOf(missing)).toContain('Invite your team /es/docs/invite [en] *');
    expect(pagerOf(missing)).toEqual([
      'prev Instalar la CLI /es/docs/instalar',
      'next Webhooks ES /es/docs/webhooks',
    ]);
  });

  it('draws Arabic right to left, every doc in English and marked', async () => {
    const page = await get('/ar/docs/webhooks');
    expect(page).toMatch(/<html lang="ar" dir="rtl"/);
    expect(sidebarOf(page)).toContain('Install the CLI /ar/docs/install [en]');
    expect(page).toContain('lang="en" dir="ltr">Guides</a>');
  });

  it('never lists a draft or a scheduled doc', async () => {
    for (const url of ['/docs/install', '/es/docs/instalar', '/ar/docs/install']) {
      const page = await get(url);
      expect(page).not.toContain('Draft doc');
      expect(page).not.toContain('Later doc');
    }
  });

  it('updates every language’s kept pages when a doc is published', async () => {
    const pages = ['/docs/install', '/docs/api/keys', '/es/docs/instalar', '/ar/docs/install'];
    for (const url of pages) await get(url);
    await publish({ path: '/docs/faq', title: 'Questions', group: 'Connect', order: 5 });
    // Every language's docs pages carry the default language's kind: cleared at once, no job.
    expect(await get('/docs/install')).toContain('>Questions</a>');
    expect(sidebarOf(await get('/es/docs/instalar'))).toContain('Questions /es/docs/faq [en]');
    expect(sidebarOf(await get('/ar/docs/install'))).toContain('Questions /ar/docs/faq [en]');
    // Another tab's sidebar doesn't list it.
    expect(await get('/docs/api/keys')).not.toContain('>Questions</a>');
  });

  it('reads the menu with one query, and none outside docs pages', async () => {
    const c = ctx();
    const execute = vi.spyOn(c.em, 'execute');
    const docs = await liveDocs(c, 'es');
    expect(execute).toHaveBeenCalledTimes(1);
    expect(docs.map((d) => d.title)).toContain('Invite your team');
    expect(await docsMenus?.(c, 'en', 'blog')).toEqual({});
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('changes another language’s kept sidebar at once on a rename and an unpublish', async () => {
    const invite = DOCS.find((d) => d.path === '/docs/invite') as Doc;
    const [row] = await t.app.orm.em
      .fork()
      .execute<{ id: string }[]>(
        "select id from content_items where kind = ? and locale = 'en' and key = 'docs.invite'",
        [DOC_KIND],
      );
    const id = (row as { id: string }).id;
    expect(sidebarOf(await get('/es/docs/instalar'))).toContain(
      'Invite your team /es/docs/invite [en]',
    );
    const draft = await updateRecord(ctx(), id, {
      content: { title: 'Bring your team' },
      baseVersionId: null,
      revision: null,
    });
    await publishRecord(ctx(), id, {
      versionId: draft.versionId,
      revision: draft.revision as string,
    });
    const renamed = sidebarOf(await get('/es/docs/instalar'));
    expect(renamed).toContain('Bring your team /es/docs/invite [en]');
    expect(renamed.join()).not.toContain(invite.title);
    await unpublishRecord(ctx(), id);
    expect(sidebarOf(await get('/es/docs/instalar')).join()).not.toContain('/es/docs/invite');
  });
});
