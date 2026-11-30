import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { intlLoaders } from '../test/intl-loaders.ts';
import { installIntl } from './intl-platform.native.ts';

// One engine for the file, in order: FormatJS polyfills install themselves once per process.
// It starts with Intl.Locale and canonical locales but none of the four formatters.
beforeAll(() => {
  const { getCanonicalLocales, Locale } = Intl;
  vi.stubGlobal('Intl', { getCanonicalLocales, Locale });
});
afterAll(() => vi.unstubAllGlobals());

it('warns once, naming intlLoaders and the generate command, when no loaders are passed', async () => {
  const warn = vi.fn();
  await installIntl(['en', 'es'], {}, warn);
  expect(warn).toHaveBeenCalledOnce();
  const message = String(warn.mock.calls[0]?.[0]);
  expect(message).toContain('en, es');
  expect(message).toContain('intlLoaders');
  expect(message).toContain('pnpm ape i18n generate');
});

it('does not warn when the loaders cover every configured locale', async () => {
  const warn = vi.fn();
  await installIntl(['en', 'es'], intlLoaders, warn);
  expect(warn).not.toHaveBeenCalled();
});

it('warns once naming only the locale a generated map lacks', async () => {
  const warn = vi.fn();
  await installIntl(['en', 'es', 'fr'], intlLoaders, warn);
  expect(warn).toHaveBeenCalledOnce();
  const message = String(warn.mock.calls[0]?.[0]);
  expect(message).toContain('missing for fr:');
  expect(message).not.toContain('es');
});
