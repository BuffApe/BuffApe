// The `docs` menu from rows, without a database: tabs from paths, groups and loose links, labels
// without a docs home or a section's own doc, translations from any original, the rows the query
// may return, and the limit on docs.
import type { Ctx } from '@buffcore/server';
import { describe, expect, it, vi } from 'vitest';
import { DOC_KIND } from '../kind/index.ts';
import { docsMenus, liveDocs, MAX_DOCS } from './source.ts';
import { docsFor, docsMenu, type NavDoc } from './tree.ts';

const doc = (path: string, more: Partial<NavDoc> = {}): NavDoc => ({
  id: path,
  sourceItemId: null,
  locale: 'en',
  path,
  title: path,
  group: null,
  order: null,
  ...more,
});
const options = { locale: 'en', href: (d: NavDoc) => d.path, homeLabel: 'Docs' };

describe('the docs menu', () => {
  it('labels tabs with no docs home and no section doc, and keeps loose docs in place', () => {
    const links = docsMenu(
      [
        doc('/docs/b', { title: 'B', order: 2 }),
        doc('/docs/a', { title: 'A', group: 'G', order: 1 }),
        doc('/docs/ref/x', { title: 'X' }),
        doc('/docs/ref/w', { title: 'W' }),
        doc('/elsewhere', { title: 'Odd' }),
      ],
      options,
    );
    expect(links).toEqual([
      {
        label: 'Docs',
        href: '/docs/a',
        children: [
          { label: 'G', children: [{ label: 'A', href: '/docs/a' }] },
          { label: 'B', href: '/docs/b' },
          { label: 'Odd', href: '/elsewhere' },
        ],
      },
      {
        label: 'ref',
        href: '/docs/ref/w',
        children: [
          { label: 'W', href: '/docs/ref/w' },
          { label: 'X', href: '/docs/ref/x' },
        ],
      },
    ]);
  });

  it('shows only section tabs when every doc is in one, a borrowed tab marked', () => {
    const links = docsMenu(
      [doc('/docs/api', { title: 'API' }), doc('/docs/api/keys', { title: 'Keys', locale: 'es' })],
      { ...options, locale: 'es' },
    );
    expect(links).toEqual([
      {
        label: 'API',
        href: '/docs/api',
        locale: 'en',
        children: [
          { label: 'API', href: '/docs/api', locale: 'en' },
          { label: 'Keys', href: '/docs/api/keys' },
        ],
      },
    ]);
    expect(docsMenu([], options)).toEqual([]);
  });

  it('keeps an untranslated doc’s own group when no translated mate names it', () => {
    const docs = [
      doc('/docs/a', { group: 'Alone' }),
      doc('/docs/b', { group: 'Pair' }),
      doc('/docs/b', { id: 'b-es', sourceItemId: '/docs/b', locale: 'es', group: null }),
      doc('/docs/c'),
      doc('/docs/d', { group: 'Two' }),
      doc('/docs/e', { group: 'Two' }),
      doc('/docs/f', { group: 'Two' }),
      doc('/docs/d', { id: 'd-es', sourceItemId: '/docs/d', locale: 'es', group: 'Dos' }),
      doc('/docs/e', { id: 'e-es', sourceItemId: '/docs/e', locale: 'es', group: 'Dos bis' }),
      doc('/docs/h'),
      doc('/docs/h', { id: 'h-es', sourceItemId: '/docs/h', locale: 'es' }),
      doc('/docs/solo', { id: 'solo-es', locale: 'es' }),
    ];
    expect(docsFor(docs, 'es', 'en').map((d) => `${d.id} ${d.group}`)).toEqual([
      'b-es null',
      'd-es Dos',
      'e-es Dos bis',
      'h-es null',
      'solo-es null',
      '/docs/a Alone',
      '/docs/c null',
      '/docs/f Dos',
    ]);
    expect(docsFor(docs, 'en', 'en')).toHaveLength(7);
    // Same place and title: by path.
    const same = docsMenu(
      [doc('/docs/z', { title: 'T' }), doc('/docs/y', { title: 'T' })],
      options,
    );
    expect(same[0]?.children?.map((l) => l.href)).toEqual(['/docs/y', '/docs/z']);
  });
});

describe('reading the docs', () => {
  it('skips rows with no path or title, and reads an order given as text', async () => {
    const rows = [
      {
        id: '1',
        source_item_id: null,
        locale: 'en',
        path: '/docs/a',
        title: 'A',
        group: '',
        order: '3',
      },
      {
        id: '2',
        source_item_id: null,
        locale: 'en',
        path: null,
        title: 'B',
        group: null,
        order: null,
      },
      {
        id: '3',
        source_item_id: null,
        locale: 'en',
        path: '/docs/c',
        title: null,
        group: null,
        order: 1,
      },
      {
        id: '4',
        source_item_id: null,
        locale: 'en',
        path: '/docs/d',
        title: 'D',
        group: 'G',
        order: 'x',
      },
    ];
    const execute = vi.fn(async () => rows);
    const ctx = { app: { product: { locales: [] } }, em: { execute } } as unknown as Ctx;
    expect(await liveDocs(ctx, 'en')).toEqual([
      doc('/docs/a', { id: '1', title: 'A', order: 3 }),
      doc('/docs/d', { id: '4', title: 'D', group: 'G' }),
    ]);
    expect(execute).toHaveBeenCalledWith(expect.stringContaining('live_version_id'), [
      DOC_KIND,
      'en',
      'en',
      MAX_DOCS + 1,
    ]);
    // No live docs: no menu.
    execute.mockResolvedValueOnce([]);
    expect(await docsMenus?.(ctx, 'en', 'docs')).toEqual({});
  });
});

describe('translations from any language', () => {
  it('shows a Spanish original once, in Spanish and in English', () => {
    const docs = [
      doc('/docs/a', { id: 'es', locale: 'es', title: 'Original' }),
      doc('/docs/a', { id: 'en', sourceItemId: 'es', title: 'Translation' }),
    ];
    expect(docsFor(docs, 'es', 'en').map((d) => d.id)).toEqual(['es']);
    expect(docsFor(docs, 'en', 'en').map((d) => d.id)).toEqual(['en']);
  });

  it('shows a French original’s translations once in each language', () => {
    const docs = [
      doc('/docs/fr', { id: 'fr', locale: 'fr', title: 'Original', group: 'Groupe' }),
      doc('/docs/en', { id: 'en', sourceItemId: 'fr', group: 'Group' }),
      doc('/docs/es', { id: 'es', sourceItemId: 'fr', locale: 'es', group: 'Grupo' }),
      doc('/docs/other', { id: 'other', group: 'Group' }),
    ];
    // The query reads the reader's language and the default one only.
    const read = (locale: string) => docs.filter((d) => d.locale === locale || d.locale === 'en');
    expect(docsFor(read('es'), 'es', 'en').map((d) => `${d.id} ${d.group}`)).toEqual([
      'es Grupo',
      'other Grupo',
    ]);
    expect(docsFor(read('fr'), 'fr', 'en').map((d) => d.id)).toEqual(['fr', 'other']);
  });

  it('marks a borrowed group name with its language, a translated one not', () => {
    const docs = docsFor(
      [
        doc('/docs/a', { group: 'Lone' }),
        doc('/docs/b', { group: 'Pair' }),
        doc('/docs/b', { id: 'b', sourceItemId: '/docs/b', locale: 'es', group: 'Par' }),
        doc('/docs/c', { group: 'Pair' }),
      ],
      'es',
      'en',
    );
    const links = docsMenu(docs, { ...options, locale: 'es' });
    expect(links[0]?.children?.map((g) => [g.label, g.locale ?? null])).toEqual([
      ['Lone', 'en'],
      ['Par', null],
    ]);
  });
});

describe('the limit on docs', () => {
  it('lists the first docs by order past the limit, and warns once', async () => {
    const rows = Array.from({ length: MAX_DOCS + 1 }, (_, i) => ({
      id: String(i),
      source_item_id: null,
      locale: 'en',
      path: `/docs/d${i}`,
      title: `D${i}`,
      group: null,
      order: MAX_DOCS - i,
    }));
    const warn = vi.fn();
    const ctx = {
      app: { product: { locales: ['en'] } },
      em: { execute: vi.fn(async () => rows) },
      log: { warn },
    } as unknown as Ctx;
    const docs = await liveDocs(ctx, 'en');
    expect(docs).toHaveLength(MAX_DOCS);
    expect([docs[0]?.order, docs.at(-1)?.order]).toEqual([0, MAX_DOCS - 1]);
    await liveDocs(ctx, 'en');
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
