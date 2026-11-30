import { describe, expect, it } from 'vitest';
import { checkStrings } from './coverage.ts';

const en = {
  'a.one': 'Hi {name}',
  'a.two': 'Bye',
  'a.three': 'You have {count, plural, one {# note} other {# notes}}',
};

describe('checkStrings', () => {
  it('counts what ape i18n check lists, for each offered language but English', () => {
    const check = checkStrings(
      { en, es: { 'a.one': 'Hola {nombre}', 'a.three': 'Tienes {n} notas', 'a.extra': 'x' } },
      ['en', 'es'],
    );
    expect(check.total).toBe(3);
    expect(check.locales).toEqual(['es']);
    expect(check.problems.map((p) => `${p.locale}:${p.key}:${p.kind}`)).toEqual([
      'es:a.one:placeholders',
      'es:a.two:missing',
      'es:a.three:placeholders',
      'es:a.extra:unused',
    ]);
  });

  it('reads a regional language from its base language, and a language with no catalog as all missing', () => {
    const check = checkStrings({ en, es: { 'a.two': 'Adiós' } }, ['en', 'es-US', 'vi']);
    expect(check.locales).toEqual(['es-US', 'vi']);
    const by = (locale: string) => check.problems.filter((p) => p.locale === locale);
    expect(by('es-US').map((p) => p.key)).toEqual(['a.one', 'a.three']);
    expect(by('vi').map((p) => p.kind)).toEqual(['missing', 'missing', 'missing']);
  });

  it('is clean for a complete language, and checks nothing when English is the only one', () => {
    const complete = {
      'a.one': 'Hola {name}',
      'a.two': 'Adiós',
      'a.three': '{count, plural, one {# nota} other {# notas}}',
    };
    expect(checkStrings({ en, es: complete }, ['en', 'es']).problems).toEqual([]);
    expect(checkStrings({ en }, ['en'])).toEqual({ total: 3, locales: [], problems: [] });
  });

  it('reports an English message that does not parse, once, with locale en', () => {
    const check = checkStrings({ en: { 'a.bad': 'Hi {name' }, es: { 'a.bad': 'Hola' } }, [
      'en',
      'es',
    ]);
    expect(check.problems.map((p) => `${p.locale}:${p.key}:${p.kind}`)).toEqual([
      'en:a.bad:invalid',
    ]);
  });
});
