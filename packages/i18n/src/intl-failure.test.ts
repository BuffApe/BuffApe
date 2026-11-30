import { afterEach, expect, it, vi } from 'vitest';
import { intlLoaders } from '../test/intl-loaders.ts';
import { ensureIntl } from './ensure-intl.ts';
import { formatList } from './format.ts';
import { installIntl } from './intl-platform.native.ts';

const { failed } = vi.hoisted(() => ({ failed: new Error('Cannot load native Intl') }));
vi.mock('./intl-platform', () => {
  throw failed;
});
vi.mock('@formatjs/intl-listformat/locale-data/en.js', () => {
  throw failed;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('resolves startup and warns once when importing the native polyfills fails', async () => {
  vi.stubGlobal('Intl', {});
  vi.stubGlobal('navigator', { product: 'ReactNative' });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

  await expect(ensureIntl(['en'], intlLoaders)).resolves.toBeUndefined();
  await expect(ensureIntl(['es'], intlLoaders)).resolves.toBeUndefined();
  expect(warn).toHaveBeenCalledTimes(1);
});

it('continues loading locale data after a FormatJS data import fails', async () => {
  const { getCanonicalLocales, Locale, PluralRules, RelativeTimeFormat, DisplayNames } = Intl;
  vi.stubGlobal('Intl', {
    getCanonicalLocales,
    Locale,
    PluralRules,
    RelativeTimeFormat,
    DisplayNames,
  });
  const warn = vi.fn();

  await expect(installIntl(['en', 'es'], intlLoaders, warn)).resolves.toBeUndefined();
  expect(warn).toHaveBeenCalledTimes(1);
  expect(Intl.ListFormat.supportedLocalesOf(['en', 'es'])).toEqual(['es']);
  expect(formatList('es', ['a', 'b', 'c'])).toBe('a, b y c');
});

it('warns when a missing formatter has no supplied locale loaders', async () => {
  const { getCanonicalLocales, Locale, PluralRules, RelativeTimeFormat, DisplayNames } = Intl;
  vi.stubGlobal('Intl', {
    getCanonicalLocales,
    Locale,
    PluralRules,
    RelativeTimeFormat,
    DisplayNames,
  });
  const warn = vi.fn();

  await installIntl(['en'], {}, warn);

  expect(warn).toHaveBeenCalledOnce();
  expect(String(warn.mock.calls[0]?.[0])).toMatch(
    /missing for en.*intlLoaders.*pnpm ape i18n generate/,
  );
  expect(Intl.ListFormat).toBeUndefined();
});
