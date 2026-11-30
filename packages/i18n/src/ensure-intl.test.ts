import { afterEach, expect, it, vi } from 'vitest';
import { intlLoaders } from '../test/intl-loaders.ts';
import { ensureIntl, formatList, formatRelativeTime } from './index.ts';

const imports = vi.hoisted(() => vi.fn());
vi.mock('./intl-platform', async () => {
  imports();
  return import('./intl-platform.native.ts');
});

afterEach(() => {
  vi.unstubAllGlobals();
  imports.mockClear();
});

it('does not import a polyfill on native when Intl supports all the requested locales', async () => {
  vi.stubGlobal('navigator', { product: 'ReactNative' });
  const pending = ensureIntl(['en', 'es'], intlLoaders);
  await vi.dynamicImportSettled();
  expect(imports).not.toHaveBeenCalled();
  expect(pending).toBeUndefined();
});

it('leaves Intl alone on web and Node', async () => {
  vi.stubGlobal('Intl', {});
  vi.stubGlobal('navigator', undefined);
  expect(ensureIntl(['en', 'es'], intlLoaders)).toBeUndefined();
  vi.stubGlobal('navigator', { product: 'Gecko' });
  expect(ensureIntl(['en', 'es'], intlLoaders)).toBeUndefined();
  await vi.dynamicImportSettled();
  expect(imports).not.toHaveBeenCalled();
});

it('installs missing native Intl APIs with the requested locales before formatting', async () => {
  const { NumberFormat, DateTimeFormat } = Intl;
  vi.stubGlobal('Intl', { NumberFormat, DateTimeFormat });
  vi.stubGlobal('navigator', { product: 'ReactNative' });

  const list = intlLoaders.ListFormat.map((load) => vi.fn(load));
  const loaders = { ...intlLoaders, ListFormat: list };
  await Promise.all([ensureIntl(['en-US', 'es'], loaders), ensureIntl(['es', 'en-US'], loaders)]);

  expect(imports).toHaveBeenCalledTimes(1);
  for (const load of list) expect(load).toHaveBeenCalledTimes(1);
  expect(Intl.getCanonicalLocales(['EN', 'ES'])).toEqual(['en', 'es']);
  expect(new Intl.Locale('es').maximize().language).toBe('es');
  expect(new Intl.PluralRules('es').select(1)).toBe('one');
  expect(new Intl.DisplayNames('es', { type: 'language' }).of('es')).toBe('español');
  expect(formatList('en', ['a', 'b', 'c'])).toBe('a, b, and c');
  expect(formatList('es', ['a', 'b', 'c'])).toBe('a, b y c');
  expect(formatRelativeTime('en', -1, 'day')).toBe('yesterday');
  expect(formatRelativeTime('es', -1, 'day')).toBe('ayer');
  for (const format of [
    'ListFormat',
    'RelativeTimeFormat',
    'DisplayNames',
    'PluralRules',
  ] as const) {
    expect(Intl[format].supportedLocalesOf(['en', 'es', 'fr'])).toEqual(['en', 'es']);
  }
  expect(Intl.NumberFormat).toBe(NumberFormat);
  expect(Intl.DateTimeFormat).toBe(DateTimeFormat);
  expect(ensureIntl(['en-US', 'es'], loaders)).toBeUndefined();
});
