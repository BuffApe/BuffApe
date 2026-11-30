import { describe, expect, it } from 'vitest';
import { checkCatalogs } from './catalog.ts';
import { createI18n } from './i18n.ts';

// The runtime reads angle brackets as plain text (i18next-icu parses with `ignoreTag`), so the
// check, the pseudo-locales and the runtime must all agree on a note that shows an address.
const NOTE = 'then subscribe https://<this server>/v1/webhooks/ses to the topic';
const NOTE_ES = 'y suscribe https://<este servidor>/v1/webhooks/ses al tema';
const BOLD = 'a <b>bold</b> word';

const kinds = (problems: ReturnType<typeof checkCatalogs>) =>
  problems.map((p) => `${p.locale}:${p.key}:${p.kind}`);

describe('checkCatalogs: what the runtime would throw on', () => {
  it('refuses an unbalanced brace, a plural with no other and a format the runtime cannot build', () => {
    const problems = checkCatalogs(
      {
        'a.brace': 'Hello {name',
        'a.plural': '{n, plural, one {a}}',
        'a.currency': '{n, number, ::currency}',
      },
      {},
    );
    expect(kinds(problems)).toEqual([
      'en:a.brace:invalid',
      'en:a.plural:invalid',
      'en:a.currency:invalid',
    ]);
    expect(problems.map((p) => p.detail)).toEqual([
      expect.stringContaining('EXPECT_ARGUMENT_CLOSING_BRACE'),
      expect.stringContaining('MISSING_OTHER_CLAUSE'),
      expect.stringContaining('Currency code is required'),
    ]);
  });

  it('reports a broken Spanish message on es, and still checks it when English is broken too', () => {
    expect(
      kinds(checkCatalogs({ 'a.one': 'Hi {name}' }, { es: { 'a.one': 'Hola {name' } })),
    ).toEqual(['es:a.one:invalid']);
    expect(
      kinds(checkCatalogs({ 'a.one': 'Hi {name' }, { es: { 'a.one': 'Hola {name' } })),
    ).toEqual(['en:a.one:invalid', 'es:a.one:invalid']);
    // A key nothing defines in English is read too.
    expect(kinds(checkCatalogs({}, { es: { 'a.extra': '{n, plural, one {a}}' } }))).toEqual([
      'es:a.extra:unused',
      'es:a.extra:invalid',
    ]);
  });

  it('passes ordinary messages: apostrophes, a plural with #, a select, text with angle brackets', () => {
    const source = {
      'a.apostrophe': "It’s here and it's {n} away",
      'a.plural': '{n, plural, one {# item} other {# items}}',
      'a.select': '{kind, select, a {Alpha} other {Other}}',
      'a.money': '{n, number, ::currency/USD} on {d, date, short}',
      'a.note': NOTE,
      'a.bold': BOLD,
    };
    const es = {
      'a.apostrophe': 'Está aquí y está a {n}',
      'a.plural': '{n, plural, one {# cosa} other {# cosas}}',
      'a.select': '{kind, select, a {Alfa} other {Otro}}',
      'a.money': '{n, number, ::currency/USD} el {d, date, short}',
      'a.note': NOTE_ES,
      'a.bold': 'una palabra <b>en negrita</b>',
    };
    expect(checkCatalogs(source, { es })).toEqual([]);
  });

  it('reports nothing for an empty catalog or a catalog of plain text', () => {
    expect(checkCatalogs({}, {})).toEqual([]);
    expect(checkCatalogs({}, { es: {} })).toEqual([]);
    expect(
      checkCatalogs({ 'a.plain': 'Plain words.' }, { es: { 'a.plain': 'Palabras.' } }),
    ).toEqual([]);
  });
});

describe('a message the check passes renders in every language, pseudo-locales included', () => {
  it('shows angle brackets as text in en, es, en-XA and ar-XB', () => {
    const catalog = {
      en: { 'x.note': NOTE, 'x.bold': BOLD },
      es: { 'x.note': NOTE_ES, 'x.bold': BOLD },
    };
    expect(checkCatalogs(catalog.en, { es: catalog.es })).toEqual([]);
    const i18n = createI18n({ catalogs: [catalog], pseudo: true });
    expect(i18n.t('en', 'x.note')).toBe(NOTE);
    expect(i18n.t('es', 'x.note')).toBe(NOTE_ES);
    expect(i18n.t('en', 'x.bold')).toBe(BOLD);
    for (const locale of ['en-XA', 'ar-XB']) {
      expect(i18n.t(locale, 'x.note')).toContain('<');
      expect(i18n.t(locale, 'x.bold')).toContain('<');
    }
  });
});
