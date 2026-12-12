// @vitest-environment node
// The docs as Markdown end to end, on Postgres: `/docs/x.md` answers a live doc's Markdown (the
// home at `/docs.md`, another language's or the default one's in place), kept and cleared on
// publish; `llms.txt` lists every live doc by tab and group; `llms-full.txt` holds their Markdown
// up to its cap; the copy menu sits beside a doc's title. A draft, a scheduled doc, a doc taken
// down and a live doc's newer draft reach none of them.

import type { TestApp } from '@buffcore/modules/testing';
import {
  absolute,
  createRecord,
  pageStore,
  previewRecord,
  publishRecord,
  scheduleRecord,
  unpublishRecord,
  updateRecord,
} from '@buffcore/publish';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DOC_KIND } from '../kind/index.ts';
import { block, createApp, liveDoc, NO_URL, owner, saveDoc, UPLOAD } from '../test-app.ts';
import { copySource } from './copy.ts';
import { COPY_SCRIPT } from './copy-script.ts';
import { llmsFull } from './list.ts';
import { listBuilders } from './pages.ts';
import { liveContent } from './read.ts';

const para = (text: string) => block('paragraph', { text });
const SECRETS = ['secretdraft', 'scheduledword', 'takendown', 'unreleasedword'];

describe('the docs as Markdown', () => {
  let t: TestApp;
  let install = '';
  let hooks = '';
  const ctx = () => t.app.ctx({ actor: owner });
  const get = (url: string) => t.server.inject({ method: 'GET', url });
  const url = (path: string) => absolute(t.app, path);

  beforeAll(async () => {
    t = await createApp();
    await liveDoc(t, '/docs', [para('Start here.')], { title: 'Guides', summary: 'The home.' });
    install = await liveDoc(
      t,
      '/docs/install',
      [
        para('Run it.'),
        block('docs.code_group', { files: [{ label: 'sh', language: 'sh', code: 'a ``` b' }] }),
        block('docs.image', { uploadId: UPLOAD, alt: 'Map', caption: '' }),
        block('docs.image', { uploadId: NO_URL, alt: 'Not yet', caption: '' }),
        block('docs.callout', { tone: 'warning', text: 'Mind it.' }),
      ],
      { title: 'Install the CLI', summary: 'Set it up.' },
    );
    hooks = await liveDoc(t, '/docs/webhooks', [para('Hooks.')], { title: 'Webhooks' });
    await liveDoc(t, '/docs/webhooks', [para('Ganchos.')], {
      title: 'Webhooks ES',
      locale: 'es',
      sourceItemId: hooks,
    });
    await liveDoc(t, '/docs/api', [para('The API.')], { title: 'API' });
    const keys = await createRecord(ctx(), {
      kind: DOC_KIND,
      locale: 'en',
      content: {
        title: 'Keys',
        path: '/docs/api/keys',
        summary: 'Make keys.',
        fields: { group: 'Reference' },
        body: [],
      },
    });
    await publishRecord(ctx(), keys.itemId, {
      versionId: keys.versionId,
      revision: keys.revision as string,
    });
    // Never public: a draft, a scheduled doc, a doc taken down, and a live doc's newer draft.
    await saveDoc(t, '/docs/draft', [para('A secretdraft page.')]);
    const later = await saveDoc(t, '/docs/later', [para('A scheduledword page.')]);
    await scheduleRecord(ctx(), later.itemId, {
      versionId: later.versionId,
      revision: later.revision as string,
      publishAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const gone = await liveDoc(t, '/docs/gone', [para('A takendown page.')]);
    await unpublishRecord(ctx(), gone);
    await updateRecord(ctx(), install, {
      content: { body: [para('An unreleasedword in the next draft.')] },
      baseVersionId: null,
      revision: null,
    });
  });
  afterAll(() => t?.close());

  it('answers a live doc at its path plus .md, as Markdown', async () => {
    const res = await get('/docs/install.md');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('text/markdown; charset=utf-8');
    expect(res.headers['content-language']).toBe('en');
    expect(res.headers['x-robots-tag']).toBe('noindex');
    expect(res.headers['cache-control']).toBe('public, max-age=60, stale-while-revalidate=300');
    expect(res.body).toBe(
      `# Install the CLI\n\nSet it up.\n\nRun it.\n\nsh\n\n\`\`\`\`sh\na \`\`\` b\n\`\`\`\`\n\n![Map](${url(`/media/${UPLOAD}`)})\n\n> **Warning**\n>\n> Mind it.\n`,
    );
    expect((await get('/docs.md')).body).toBe('# Guides\n\nThe home.\n\nStart here.\n');
  });

  it('follows the sidebar’s languages: a translation, else the default one in place', async () => {
    const es = await get('/es/docs/webhooks.md');
    expect([es.headers['content-language'], es.body]).toEqual([
      'es',
      '# Webhooks ES\n\nGanchos.\n',
    ]);
    const fallback = await get('/es/docs/install.md');
    expect([fallback.statusCode, fallback.headers['content-language']]).toEqual([200, 'en']);
    expect(fallback.body).toContain('# Install the CLI');
    expect((await get('/es/docs.md')).body).toContain('# Guides');
  });

  it('redirects a path not written as stored, and answers 404 where no doc is live', async () => {
    const moved = await get('/docs/Install.md');
    expect([moved.statusCode, moved.headers.location]).toEqual([301, '/docs/install.md']);
    for (const path of ['/docs/draft', '/docs/later', '/docs/gone', '/docs/nothing']) {
      const res = await get(`${path}.md`);
      expect([res.statusCode, res.headers['cache-control']], path).toEqual([404, 'no-store']);
      expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
      expect(res.body).toBe('No published doc is at this address.\n');
    }
    expect((await get('/es/docs/nothing.md')).body).toBe(
      'No hay ninguna página publicada en esta dirección.\n',
    );
  });

  it('keeps a doc’s Markdown and clears it when the doc is published again', async () => {
    const first = await get('/docs/webhooks.md');
    const kept = await get('/docs/webhooks.md');
    expect([kept.body, kept.headers['content-type']]).toEqual([
      first.body,
      'text/markdown; charset=utf-8',
    ]);
    const next = await updateRecord(ctx(), hooks, {
      content: { body: [para('Hooks, again.')] },
      baseVersionId: null,
      revision: null,
    });
    await publishRecord(ctx(), hooks, {
      versionId: next.versionId,
      revision: next.revision as string,
    });
    expect((await get('/docs/webhooks.md')).body).toBe('# Webhooks\n\nHooks, again.\n');
    expect((await get('/llms-full.txt')).body).toContain('Hooks, again.');
  });

  it('lists every live doc in llms.txt, by tab and group, with its .md address', async () => {
    const res = await get('/llms.txt');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(res.body).toBe(
      [
        '# Handbook',
        '',
        '> The Handbook docs. Each page is listed with its Markdown address and summary.',
        '',
        '## Guides',
        '',
        `- [Guides](${url('/docs.md')}): The home.`,
        `- [Install the CLI](${url('/docs/install.md')}): Set it up.`,
        `- [Webhooks](${url('/docs/webhooks.md')})`,
        '',
        '## API',
        '',
        `- [API](${url('/docs/api.md')})`,
        '',
        '### Reference',
        '',
        `- [Keys](${url('/docs/api/keys.md')}): Make keys.`,
        '',
      ].join('\n'),
    );
    const es = (await get('/es/llms.txt')).body;
    expect(es).toContain('> La documentación de Handbook.');
    expect(es).toContain(`- [Webhooks ES](${url('/es/docs/webhooks.md')})`);
    expect(es).toContain(`- [Install the CLI](${url('/es/docs/install.md')}): Set it up.`);
  });

  it('holds every live doc’s Markdown in llms-full.txt, up to its cap', async () => {
    const full = (await get('/llms-full.txt')).body;
    expect(full.startsWith('# Handbook\n\n> Every page of the Handbook docs, as Markdown.\n')).toBe(
      true,
    );
    expect(full).toContain(`\n---\n\n${url('/docs/install.md')}\n\n# Install the CLI\n`);
    expect(full).toContain('# Keys\n\nMake keys.\n');
    expect(full.indexOf('# Guides')).toBeLessThan(full.indexOf('# Keys'));
    const cut = await llmsFull(ctx(), 'en', 200);
    expect(cut).toMatch(/\n---\n\n\d+ more pages are left out to keep this file small/);
    expect(await llmsFull(ctx(), 'es', 10)).toContain('5 páginas más se omiten');
  });

  it('lets nothing unpublished into any Markdown output', async () => {
    const outputs = await Promise.all(
      ['/docs/install.md', '/llms.txt', '/llms-full.txt', '/es/llms.txt', '/es/llms-full.txt'].map(
        async (path) => (await get(path)).body,
      ),
    );
    for (const body of outputs) {
      for (const word of [...SECRETS, '/docs/draft', '/docs/later', '/docs/gone']) {
        expect(body).not.toContain(word);
      }
    }
  });

  it('puts the copy menu beside a live doc’s title, with its script and look', async () => {
    const page = (await get('/docs/install')).body;
    expect(page).toContain('<div class="pp-head-row"><h1 class="pp-title"');
    expect(page).toContain(
      '<a class="pp-control dc-copy-main" href="/docs/install.md" data-copy-md>',
    );
    expect(page).toContain('data-copied="Copied"');
    expect(page).toContain('.dc-copy-menu{');
    expect((await get('/es/docs/install')).body).toContain('href="/es/docs/install.md"');
    expect((await get('/docs/search.js')).body.endsWith(COPY_SCRIPT)).toBe(true);
    const preview = await previewRecord(t.app.ctx({ actor: { ...owner, preview: {} } }), install);
    expect(preview.html).not.toContain('data-copy-md');
    expect(preview.html).toContain('unreleasedword');
    // Another kind's page in the docs layout gets no menu.
    const record = { kind: 'site.page', path: '/docs/x' } as never;
    expect(copySource.pageTools?.(t.app, { locale: 'en', record })).toBeNull();
  });

  it('reads no content for no docs', async () => {
    expect((await liveContent(ctx(), [])).size).toBe(0);
  });

  it('keeps no list a reader joined after a change: the build reads the stamp', async () => {
    const quick = await liveDoc(t, '/docs/quick', [para('Go.')], { title: '1. Quick start' });
    const real = listBuilders.txt;
    let release = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    let built = () => {};
    const ready = new Promise<void>((r) => {
      built = r;
    });
    const held = vi.spyOn(listBuilders, 'txt').mockImplementationOnce(async (c, locale) => {
      const text = await real(c, locale);
      built();
      await gate;
      return text;
    });
    const first = get('/llms.txt');
    await ready;
    await unpublishRecord(ctx(), quick);
    const second = get('/llms.txt');
    // Long enough for the second reader to join the held build.
    await new Promise((r) => setTimeout(r, 300));
    release();
    const [a, b] = await Promise.all([first, second]);
    // The held build saw the doc, written as a link with its number kept.
    expect(a.body).toContain(`- [1. Quick start](${url('/docs/quick.md')})`);
    expect(b.body).toBe(a.body);
    expect((await get('/llms.txt')).body).not.toContain('Quick start');
    held.mockRestore();
  });

  it('answers a list when the cache is down, keeping nothing', async () => {
    const store = pageStore(t.app);
    const down = vi.spyOn(store, 'get').mockRejectedValue(new Error('down'));
    const res = await get('/es/llms.txt');
    expect([res.statusCode, res.headers['content-type']]).toEqual([
      200,
      'text/plain; charset=utf-8',
    ]);
    down.mockRestore();
  });
});
