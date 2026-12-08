// Content › Translations' route: strings counted as `ape i18n check` counts them, content as the
// Items list marks it. The module gets its route as its manifest will (the composition's line).
// Made-up IDs and texts only.
import { readTranslationCoverage } from '@buffcore/contracts/content';
import { runSeeds, uuidv7 } from '@buffcore/db';
import { createI18n } from '@buffcore/i18n';
import { type App, defineModule } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import inbox from '../inbox/manifest.ts';
import { coverageRoutes, translationCoverage } from './coverage.ts';
import { contentKinds } from './kinds.ts';
import content from './manifest.ts';

const text = z.object({ text: z.string().min(1).max(80) });

/** The content module serving the route: with the manifest's line, or this test's until it is added. */
const served = (content.routes ?? []).some(({ route }) => route === readTranslationCoverage)
  ? content
  : { ...content, routes: [...(content.routes ?? []), ...coverageRoutes] };

/** Test-only: two content kinds, and strings with gaps in Spanish. */
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  contributes: [contentKinds.add({ tip: { schema: text }, quiz: { schema: text } })],
  catalog: {
    en: {
      'cov.hello': 'Hello {name}',
      'cov.bye': 'Goodbye',
      'cov.count': '{n, plural, one {# item} other {# items}}',
    },
    es: { 'cov.hello': 'Hola {nombre}', 'cov.extra': 'Sobra' },
  },
});

type Headers = Record<string, string>;
const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
const support = actAs({ kind: 'operator', id: uuidv7(), roles: ['support'] });
const apiKey = actAs({
  kind: 'client',
  id: uuidv7(),
  roles: ['owner'],
  via: 'api-key',
  credentialId: uuidv7(),
});

interface Language {
  locale: string;
  strings: {
    total: number;
    missing: number;
    broken: number;
    unused: number;
    problems: { key: string; problem: string; detail?: string }[];
  };
  content: {
    kinds: { kind: string; total: number; missing: number; outdated: number }[];
    gaps: {
      kind: string;
      key: string;
      state: string;
      sourceItemId: string;
      itemId: string | null;
    }[];
  };
}

describe('Content › Translations coverage', () => {
  let t: TestApp;
  const get = (url: string, headers: Headers = owner) => t.server.inject({ url, headers });
  const coverage = async (query = '') => {
    const res = await get(`/v1/admin/content/translations${query}`);
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as { source: string; languages: Language[] };
  };
  const language = async (locale: string, query = '') =>
    (await coverage(`?locale=${locale}${query}`)).languages[0] as Language;

  type Method = 'GET' | 'POST' | 'PUT';
  const admin = async (method: Method, url: string, payload?: object) => {
    const res = await t.server.inject({
      method,
      url: `/v1/admin/content${url}`,
      headers: owner,
      ...(payload ? { payload } : {}),
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const create = (kind: string, key: string, locale = 'en') =>
    admin('POST', '/items', { kind, key, locale, content: { text: `${key} in ${locale}` } });
  const publish = async (...versionIds: string[]) => {
    const set = await admin('POST', '/sets', { kind: 'tips', title: 'Tips' });
    for (const versionId of versionIds)
      await admin('POST', `/sets/${set.id}/versions`, { versionId });
    await admin('POST', `/sets/${set.id}/submit`);
    await admin('POST', `/sets/${set.id}/publish`);
  };
  /** An English item, published. */
  const published = async (kind: string, key: string) => {
    const item = await create(kind, key);
    await publish(item.draftVersionId);
    return item;
  };
  /** A variant in `locale` of a published item; published too unless `draft`. */
  const variant = async (source: { id: string }, locale: string, draft = false) => {
    const item = await admin('POST', `/items/${source.id}/variants`, { locale });
    if (!draft) await publish(item.draftVersionId);
    return item;
  };

  beforeAll(async () => {
    t = await createTestApp({
      modules: [identity, audit, inbox, served, testing],
      product: { buffcore: '0.6.0', locales: ['en', 'es', 'de'] },
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('counts strings as ape i18n check does, for each offered language but English', async () => {
    const { source, languages } = await coverage();
    expect(source).toBe('en');
    expect(languages.map((l) => l.locale)).toEqual(['es', 'de']);

    const es = languages[0] as Language;
    expect(es.strings).toMatchObject({ missing: 2, broken: 1, unused: 1 });
    expect(es.strings.problems).toEqual([
      { key: 'cov.hello', problem: 'placeholders', detail: 'expected {name}' },
      { key: 'cov.bye', problem: 'missing' },
      { key: 'cov.count', problem: 'missing' },
      { key: 'cov.extra', problem: 'unused', detail: 'not in the English source' },
    ]);

    // German has no catalog: every English string is missing, and the total is the same.
    const fr = languages[1] as Language;
    expect(fr.strings.total).toBe(es.strings.total);
    expect(fr.strings.total).toBeGreaterThan(3);
    expect(fr.strings).toMatchObject({ missing: fr.strings.total, broken: 0, unused: 0 });
    // Listed in full under a limit above the count (the default lists 100).
    const all = await language('de', '&limit=1000');
    expect(all.strings.problems).toHaveLength(fr.strings.total);
  });

  it('cuts the lists to limit and keeps the counts exact', async () => {
    const two = await language('es', '&limit=2');
    expect(two.strings.problems.map((p) => p.key)).toEqual(['cov.hello', 'cov.bye']);
    expect(two.strings).toMatchObject({ missing: 2, broken: 1, unused: 1 });

    const none = await language('de', '&limit=0');
    expect(none.strings.problems).toEqual([]);
    expect(none.strings.missing).toBeGreaterThan(3);
    expect(none.content.gaps).toEqual([]);

    for (const limit of ['-1', '1001', 'many']) {
      expect((await get(`/v1/admin/content/translations?limit=${limit}`)).statusCode).toBe(400);
    }
  });

  it('lists the published English items with no published variant, or an outdated one', async () => {
    await published('tip', 'welcome').then((s) => variant(s, 'es'));
    await published('tip', 'goodbye');
    const draftOnly = await published('tip', 'draft-only');
    const draft = await variant(draftOnly, 'es', true);
    const moved = await published('tip', 'moved');
    const movedEs = await variant(moved, 'es');
    const v2 = await admin('PUT', `/items/${moved.id}/draft`, {
      content: { text: 'moved, again' },
    });
    await publish(v2.id);
    // A Spanish item with no link to English counts as there, whatever its version.
    const native = await published('tip', 'native');
    await create('tip', 'native', 'es').then((i) => publish(i.draftVersionId));
    await published('quiz', 'q1');
    await create('tip', 'wip'); // never published: nothing to translate yet

    const es = await language('es');
    expect(es.content.kinds).toEqual([
      { kind: 'quiz', total: 1, missing: 1, outdated: 0 },
      { kind: 'tip', total: 5, missing: 2, outdated: 1 },
    ]);
    const find = (key: string) => es.content.gaps.find((g) => g.key === key);
    expect(es.content.gaps.map((g) => `${g.kind}/${g.key}:${g.state}`)).toEqual([
      'quiz/q1:missing',
      'tip/draft-only:missing',
      'tip/goodbye:missing',
      'tip/moved:outdated',
    ]);
    // A draft not yet published is missing, and names the item to finish; an outdated variant too.
    expect(find('draft-only')).toMatchObject({ sourceItemId: draftOnly.id, itemId: draft.id });
    expect(find('goodbye')?.itemId).toBeNull();
    expect(find('moved')).toMatchObject({ sourceItemId: moved.id, itemId: movedEs.id });
    expect(find('native')).toBeUndefined();
    expect(native.id).toBeDefined();

    // The same outdated variants the Items list marks, and no others.
    const items = await admin('GET', '/items?locale=es&limit=100');
    const marked = items.items.filter((i: { outdated: boolean }) => i.outdated);
    expect(marked.map((i: { id: string }) => i.id)).toEqual([movedEs.id]);
  });

  it("counts the product's own catalogs too, which the app merges after the modules", async () => {
    const i18n = createI18n({
      catalogs: [
        { en: { 'm.one': 'One' }, es: { 'm.one': 'Uno' } },
        { en: { 'p.two': 'Two {n}', 'p.three': 'Three' }, es: { 'p.two': 'Dos' } },
      ],
    });
    const app = { i18n, product: { locales: ['en', 'es'] } } as unknown as App;
    const { languages } = await translationCoverage(
      { app, em: t.app.orm.em.fork() },
      { limit: 10 },
    );
    expect(languages).toHaveLength(1);
    expect(languages[0]?.strings).toMatchObject({ missing: 1, broken: 1, unused: 0 });
    expect(languages[0]?.strings.problems).toEqual([
      { key: 'p.two', problem: 'placeholders', detail: 'expected {n}' },
      { key: 'p.three', problem: 'missing' },
    ]);
  });

  it('counts a language nothing is translated into as all missing, and filters to one', async () => {
    const fr = await language('de');
    expect(fr.content.kinds).toEqual([
      { kind: 'quiz', total: 1, missing: 1, outdated: 0 },
      { kind: 'tip', total: 5, missing: 5, outdated: 0 },
    ]);
    expect(fr.content.gaps).toHaveLength(6);
    expect((await language('de', '&limit=1')).content.gaps).toHaveLength(1);
    expect((await language('de', '&limit=1')).content.kinds[1]).toMatchObject({ missing: 5 });

    expect((await coverage('?locale=es')).languages.map((l) => l.locale)).toEqual(['es']);
    for (const locale of ['en', 'it']) {
      const res = await get(`/v1/admin/content/translations?locale=${locale}`);
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe('not_found');
    }
  });

  it('is the Owner’s alone, and not offered to machines', async () => {
    const url = '/v1/admin/content/translations';
    expect((await get(url, support)).statusCode).toBe(403);
    expect((await get(url, {})).statusCode).toBe(401);
    expect(readTranslationCoverage).toMatchObject({ name: 'read_coverage', roles: ['owner'] });
    expect('mcp' in readTranslationCoverage).toBe(false);
    const refused = await get(url, apiKey);
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ code: 'forbidden', details: { offered: false } });
  });
});

describe('a product that offers English only', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({
      modules: [identity, audit, inbox, served, testing],
      product: { buffcore: '0.6.0', locales: ['en'] },
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('has no languages to count', async () => {
    const res = await t.server.inject({ url: '/v1/admin/content/translations', headers: owner });
    expect(res.json()).toEqual({ source: 'en', languages: [] });
    const asked = await t.server.inject({
      url: '/v1/admin/content/translations?locale=es',
      headers: owner,
    });
    expect(asked.statusCode).toBe(404);
  });
});
