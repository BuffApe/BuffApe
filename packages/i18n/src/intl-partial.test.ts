import { afterEach, expect, it, vi } from 'vitest';
import { intlLoaders } from '../test/intl-loaders.ts';
import { formatList } from './format.ts';
import { installIntl } from './intl-platform.native.ts';

afterEach(() => vi.unstubAllGlobals());

it('fills an unsupported locale and preserves other working Intl APIs', async () => {
  const { DisplayNames, PluralRules, RelativeTimeFormat, Locale, getCanonicalLocales } = Intl;
  class EnglishListFormat extends Intl.ListFormat {
    static override supportedLocalesOf(locales: string | readonly string[]) {
      return getCanonicalLocales(locales).filter((locale) => locale === 'en');
    }
  }
  vi.stubGlobal('Intl', {
    ...Object.fromEntries(
      Object.getOwnPropertyNames(Intl).map((key) => [key, Reflect.get(Intl, key)]),
    ),
    ListFormat: EnglishListFormat,
  });
  const warn = vi.fn();
  const unused = vi.fn();
  await installIntl(['en', 'es'], { ...intlLoaders, DisplayNames: [unused] }, warn);

  expect(warn).not.toHaveBeenCalled();
  expect(unused).not.toHaveBeenCalled();
  expect(Intl.DisplayNames).toBe(DisplayNames);
  expect(Intl.PluralRules).toBe(PluralRules);
  expect(Intl.RelativeTimeFormat).toBe(RelativeTimeFormat);
  expect(Intl.Locale).toBe(Locale);
  expect(Intl.getCanonicalLocales).toBe(getCanonicalLocales);
  expect(formatList('en', ['a', 'b', 'c'])).toBe('a, b, and c');
  expect(formatList('es', ['a', 'b', 'c'])).toBe('a, b y c');

  const installed = Intl.ListFormat;
  await installIntl(
    ['fr'],
    { ListFormat: [() => import('@formatjs/intl-listformat/locale-data/fr.js')] },
    warn,
  );
  expect(warn).not.toHaveBeenCalled();
  expect(Intl.ListFormat).toBe(installed);
  expect(formatList('fr', ['a', 'b', 'c'])).toBe('a, b et c');
  expect(Intl.ListFormat.supportedLocalesOf(['en', 'es', 'fr'])).toEqual(['en', 'es', 'fr']);
});
