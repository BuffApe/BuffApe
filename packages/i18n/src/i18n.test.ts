import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { argumentNames, checkCatalogs } from './catalog.ts';
import { formatDate, formatList, formatMoney } from './format.ts';
import { createI18n, validationErrors } from './i18n.ts';
import { fallbackChain, isRtl, matchLocale } from './locale.ts';
import { pseudoLocalize } from './pseudo.ts';

const reports = {
  en: {
    'reports.weekly.sessions':
      '{name} practiced {count, plural, one {# time} other {# times}} this week.',
  },
  es: {
    'reports.weekly.sessions':
      '{name} practicó {count, plural, one {# vez} other {# veces}} esta semana.',
  },
};

describe('t()', () => {
  // BuffCore's own strings in English and Spanish are built in: no `coreCatalog` needed.
  const i18n = createI18n({ catalogs: [reports], pseudo: true });

  it('formats ICU plurals in each language', () => {
    expect(i18n.t('en-US', 'reports.weekly.sessions', { name: 'Maya', count: 3 })).toBe(
      'Maya practiced 3 times this week.',
    );
    expect(i18n.t('es-US', 'reports.weekly.sessions', { name: 'Maya', count: 1 })).toBe(
      'Maya practicó 1 vez esta semana.',
    );
  });

  it('falls back along the chain, and has core strings in Spanish', () => {
    expect(i18n.t('vi', 'reports.weekly.sessions', { name: 'An', count: 2 })).toBe(
      'An practiced 2 times this week.',
    );
    expect(i18n.t('es-MX', 'core.errors.notFound')).toBe('No lo encontramos.');
  });

  it('serves pseudo-locales that keep placeholders working', () => {
    const xa = i18n.t('en-XA', 'reports.weekly.sessions', { name: 'Maya', count: 2 });
    expect(xa).toMatch(/^\[.*Maya.*2.*·+\]$/);
    expect(xa).not.toContain('practiced');
    expect(i18n.t('ar-XB', 'core.errors.notFound')).toContain(String.fromCharCode(0x202e));
  });
});

describe('pseudoLocalize', () => {
  it('leaves argument names and plural structure intact', () => {
    const message = "It's {count, plural, one {# item} other {# items}} for {name}";
    const pseudo = pseudoLocalize(message, 'en-XA');
    expect(argumentNames(pseudo)).toEqual(new Set(['count', 'name']));
    expect(pseudo.length).toBeGreaterThan(message.length);
  });

  it('keeps en-XA as long as typical Russian and Spanish, short labels included', () => {
    // Russian is about 7% longer than English in BuffCore's own catalogs, Spanish about 20%; short
    // labels grow most. en-XA is about 35% longer plus two.
    for (const [english, ...others] of [
      ['Save', 'Сохранить', 'Guardar'],
      ['Copy', 'Копировать', 'Copiar'],
      ['Unassign', 'Снять назначение', 'Desasignar'],
      ['No drafts waiting.', 'Нет черновиков в очереди.', 'No hay borradores.'],
    ] as const)
      for (const other of others)
        expect(pseudoLocalize(english, 'en-XA').length).toBeGreaterThanOrEqual(other.length);
  });
});

describe('checkCatalogs', () => {
  it('finds missing keys, broken placeholders, stray keys and unused keys', () => {
    const problems = checkCatalogs(
      { 'a.one': 'Hi {name}', 'a.two': 'Bye', 'a.three': 'Unused' },
      { es: { 'a.one': 'Hola {nombre}', 'a.extra': 'x' } },
      ['a.one', 'a.two'],
    );
    const kinds = problems.map((p) => `${p.locale}:${p.key}:${p.kind}`);
    expect(kinds).toEqual(
      expect.arrayContaining([
        'es:a.one:placeholders',
        'es:a.two:missing',
        'es:a.extra:unused',
        'en:a.three:unused',
      ]),
    );
  });
});

describe('locales and formats', () => {
  it('builds fallback chains and matches requested languages', () => {
    expect(fallbackChain('es-US')).toEqual(['es-US', 'es', 'en']);
    expect(fallbackChain('en-XA')).toEqual(['en-XA', 'en']);
    expect(matchLocale('es-MX,es;q=0.9,en;q=0.5', ['en', 'es-US'])).toBe('es-US');
    expect(matchLocale('fr-FR', ['en', 'es'])).toBe('en');
    expect(isRtl('ar-EG')).toBe(true);
    expect(isRtl('ar-XB')).toBe(true);
    expect(isRtl('vi')).toBe(false);
  });

  it('shows a day with no time as that day in every time zone', () => {
    expect(formatDate('en-US', '2026-10-13')).toBe('Oct 13, 2026');
    expect(formatDate('en-US', '2026-01-01', { dateStyle: 'long' })).toBe('January 1, 2026');
    // A time still shows in the reader's zone, as asked.
    expect(formatDate('en-US', '2026-10-13T03:00:00Z', { timeZone: 'America/New_York' })).toBe(
      '10/12/2026',
    );
  });

  it('formats money and lists per locale', () => {
    expect(formatMoney('en-US', 3900, 'USD')).toBe('$39.00');
    expect(formatMoney('es-US', 3900, 'USD')).toMatch(/39[.,]00/);
    expect(formatList('es', ['uno', 'dos', 'tres'])).toBe('uno, dos y tres');
  });

  it('localizes validation messages', () => {
    const schema = z.object({ email: z.email() });
    const es = schema.safeParse({ email: 'x' }, { error: validationErrors('es-US') });
    const en = schema.safeParse({ email: 'x' }, { error: validationErrors('en') });
    expect(es.success || en.success).toBe(false);
    expect(es.error?.issues[0]?.message).not.toBe(en.error?.issues[0]?.message);
  });
});
