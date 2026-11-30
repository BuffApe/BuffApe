// Catalog translation: an app's English strings become `catalog` items, a translation run drafts
// the missing ones in Spanish, each drafted string meets the catalog's checks (each broken once
// here, and drafted again), the set waits for review, and only published strings are approved.
// A changed English string is drafted again; Content › Translations leaves the kind out.
// Fixtures only.
import { createI18n } from '@buffcore/i18n';
import type { Ctx } from '@buffcore/server';
import { createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aiModule } from '../ai/manifest.ts';
import audit from '../audit/manifest.ts';
import { translationCoverage } from '../content/coverage.ts';
import content from '../content/manifest.ts';
import { publishSet } from '../content/publish.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import inbox from '../inbox/manifest.ts';
import { approvedStrings, runNow, translateCatalog } from './catalog.ts';
import { catalogChecks, itemKeyOf, itemKeys, maxLength } from './catalog-checks.ts';
import en from './locales/en.ts';
import { generationModule } from './manifest.ts';

const MODEL = 'claude-haiku-5-5';

const ENGLISH = {
  'shop.greeting': 'Hello {name}',
  'shop.bye': 'Bye',
  'shop.terms': 'Read the <b>terms</b>',
  'shop.count': '{count, plural, one {# item} other {# items}}',
  'shop.kept': 'Kept',
};
/** Each first draft breaks one check; drafted again, it passes. */
const FIRST = {
  'shop.greeting': 'Hola {nombre}',
  'shop.bye': 'Adiós, hasta muy pronto amigo',
  'shop.terms': 'Lee los <b>términos</b> <a>aquí</a>',
  'shop.count': '{count, plural, one {# artículo} other {# artículos}',
};
const FIXED = {
  'shop.greeting': 'Hola {name}',
  'shop.bye': 'Adiós',
  'shop.terms': 'Lee los <b>términos</b>',
  'shop.count': '{count, plural, one {# artículo} other {# artículos}}',
};
const REASONS = {
  'shop.greeting': ["placeholders: content/text must keep the source's placeholders: {name}."],
  'shop.bye': ['length: The text is 29 characters; keep it within 15, near the source.'],
  'shop.terms': ['markup: The text adds tags the source lacks: a.'],
  'shop.count': [
    "placeholders: content/text must keep the source's placeholders: {count}.",
    "icu: The text isn't a valid message: check its braces and plural forms.",
  ],
};
const HI = { en: 'Hi {name}', es: 'Hola, {name}' };

const item = (key: string, text: string) => ({ key, content: { text } });
const profile = {
  runtime: 'direct' as const,
  candidates: [{ provider: 'anthropic' as const, model: MODEL }] as const,
  instructions: 'v1',
  limits: { maxOutputTokens: 800, timeoutMs: 8000 },
};
const ai = aiModule({
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: { 'i18n.translate': profile, 'content.qa': profile },
  prices: { [MODEL]: { input: 1, output: 5 } },
  fixtures: {
    'i18n.translate': [
      ...Object.entries(FIRST).map(([key, text]) => ({
        when: { redo: { ...item(key, text), reasons: REASONS[key as keyof typeof REASONS] } },
        output: { items: [item(key, FIXED[key as keyof typeof FIXED])] },
      })),
      // The English greeting changed: only it is drafted again.
      {
        when: { items: [item('shop.greeting', HI.en)] },
        output: { items: [item('shop.greeting', HI.es)] },
      },
      {
        when: { kind: 'catalog', to: 'es' },
        output: { items: Object.entries(FIRST).map(([key, text]) => item(key, text)) },
      },
    ],
    'content.qa': [{ output: { passed: true, reasons: [] } }],
  },
});
const generation = generationModule({
  kinds: {},
  qa: { class: 'authoring', instructions: { v1: 'Check each string reads naturally.' } },
});

const t = createI18n({ catalogs: [{ en }] }).t.bind(null, 'en');

describe('the catalog checks', () => {
  const check = (source: string, translated: string) =>
    catalogChecks(t, { source: { text: source }, translated: { text: translated } });

  it('pass a string that parses, adds no tag and stays near the length', () => {
    expect(check('Read the <b>terms</b>', 'Lee los <b>términos</b>')).toEqual({
      icu: null,
      markup: null,
      length: null,
    });
  });

  it('each fail once', () => {
    expect(check('Hello', 'Hola {').icu).toMatch(/valid message/);
    expect(check('Hello', 'Hola <script>x</script>').markup).toMatch(/: script\.$/);
    const max = maxLength('Bye');
    expect(max).toBe(15);
    expect(check('Bye', 'x'.repeat(max)).length).toBeNull();
    expect(check('Bye', 'x'.repeat(max + 1)).length).toMatch(/16 characters/);
  });

  it('give each message key an item key, refusing those that cannot be one', () => {
    expect(itemKeyOf('notes.errors.imageNotFound')).toBe('notes.errors.image-not-found');
    expect(itemKeyOf(`a.${'b'.repeat(120)}`)).toBeNull();
    expect(itemKeys(['a.bC', 'a.b-c', 'a.d'])).toEqual({
      keys: new Map([
        ['a.b-c', 'a.bC'],
        ['a.d', 'a.d'],
      ]),
      unfit: ['a.b-c'],
    });
  });
});

describe('Catalog translation', () => {
  let app: TestApp;
  let ctx: Ctx;
  const translate = (english: Record<string, string>, missing: string[]) =>
    translateCatalog(ctx, { locale: 'es', english, missing, title: 'Strings in Spanish' });
  const missing = ['shop.greeting', 'shop.bye', 'shop.terms', 'shop.count'];

  beforeAll(async () => {
    app = await createTestApp({
      modules: [identity, audit, inbox, content, ai, generation],
      product: { features: ['ai', 'generation'] },
    });
    ctx = app.app.ctx({ actor: { kind: 'agent', id: 'ape-i18n' } });
  });
  afterAll(async () => {
    await closeAuth(app.app);
    await app?.close();
  });

  let setId = '';

  it('drafts the missing strings; each broken check drafts that string again; the set waits for review', async () => {
    const done = await translate(ENGLISH, missing);
    expect(done).toMatchObject({ waiting: [], approved: [], unfit: [] });
    await drainJobs(app.app);
    const run = await runNow(ctx, done.run?.id ?? '');
    expect(run).toMatchObject({ status: 'done', kind: 'catalog', itemCount: 4, flaggedCount: 0 });
    for (const drafted of run.items) {
      const key = drafted.key as keyof typeof REASONS;
      expect(drafted).toMatchObject({ result: 'regenerated', locale: 'es' });
      expect(drafted.qa?.reasons.map((r) => `${r.check}: ${r.text}`)).toEqual(REASONS[key]);
      expect(drafted.checks).toMatchObject({ icu: null, markup: null, length: null });
    }
    expect(run.setState).toBe('in_review');
    setId = run.setId;
    // English is the source: published at once, and not drafted.
    const english = await ctx.em
      .fork()
      .execute(
        "select count(*)::int as n from content_items where kind = 'catalog' and locale = 'en' and live_version_id is not null",
      );
    expect(english).toEqual([{ n: 4 }]);
    // Waiting in review, nothing is approved yet.
    expect(await approvedStrings(ctx, 'es')).toEqual([]);
    expect(await translate(ENGLISH, missing)).toMatchObject({
      run: null,
      waiting: missing,
    });
  });

  it('approves only what a published set holds; until pulled, it is not drafted again', async () => {
    await publishSet(ctx, setId);
    const approved = await approvedStrings(ctx, 'es');
    expect(approved.map((a) => [a.key, a.text, a.earlier])).toEqual([
      ['shop.bye', FIXED['shop.bye'], []],
      ['shop.count', FIXED['shop.count'], []],
      ['shop.greeting', FIXED['shop.greeting'], []],
      ['shop.terms', FIXED['shop.terms'], []],
    ]);
    expect(await translate(ENGLISH, missing)).toMatchObject({ run: null, approved: missing });
    // Pulled: nothing is missing, nothing changed.
    expect(await translate(ENGLISH, [])).toMatchObject({ run: null, approved: [] });
  });

  it('drafts a string again when its English changes, keeping what was approved before', async () => {
    const done = await translate({ ...ENGLISH, 'shop.greeting': HI.en }, []);
    expect(done.run?.input).toMatchObject({ items: [item('shop.greeting', HI.en)] });
    await drainJobs(app.app);
    const run = await runNow(ctx, done.run?.id ?? '');
    expect(run).toMatchObject({ status: 'done', itemCount: 1 });
    await publishSet(ctx, run.setId);
    const greeting = (await approvedStrings(ctx, 'es')).find((a) => a.key === 'shop.greeting');
    expect(greeting).toEqual({
      key: 'shop.greeting',
      text: HI.es,
      earlier: [FIXED['shop.greeting']],
    });
  });

  it('leaves the catalog kind out of Content › Translations: strings are counted from the files', async () => {
    const coverage = await translationCoverage(ctx, { limit: 10 });
    expect(coverage.languages[0]?.content).toEqual({ kinds: [], gaps: [] });
  });
});
