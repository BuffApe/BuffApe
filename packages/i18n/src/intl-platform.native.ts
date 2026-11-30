import type { IntlLoaders } from './ensure-intl.ts';
import {
  hasCanonicalLocales,
  hasLocale,
  type IntlFormat,
  intlFormats,
  supportsLocales,
} from './intl-support.ts';

const polyfills = {
  PluralRules: () => import('@formatjs/intl-pluralrules/polyfill-force.js'),
  ListFormat: () => import('@formatjs/intl-listformat/polyfill-force.js'),
  RelativeTimeFormat: () => import('@formatjs/intl-relativetimeformat/polyfill-force.js'),
  DisplayNames: () => import('@formatjs/intl-displaynames/polyfill-force.js'),
};

async function installCanonicalLocales(): Promise<void> {
  if (hasCanonicalLocales()) return;
  // Intl.Locale imports this implementation too. Its side-effect entry bundles a second copy.
  const { getCanonicalLocales } = await import('@formatjs/intl-getcanonicallocales');
  globalThis.Intl ??= {} as typeof Intl;
  Object.defineProperty(Intl, 'getCanonicalLocales', {
    configurable: true,
    writable: true,
    value: getCanonicalLocales,
  });
}

async function installLocale(): Promise<void> {
  if (hasLocale()) return;
  const { shouldPolyfill } = await import('@formatjs/intl-locale/should-polyfill.js');
  if (shouldPolyfill()) await import('@formatjs/intl-locale/polyfill.js');
}

async function installFormat(
  name: IntlFormat,
  locales: readonly string[],
  data: IntlLoaders[IntlFormat],
  warn: (error: unknown) => void,
): Promise<void> {
  if (supportsLocales(name, locales)) return;
  // No data supplied: installIntl names the missing locales once, after the loads.
  if (!data?.length) return;
  if (!(Intl[name] as { polyfilled?: boolean } | undefined)?.polyfilled) {
    // The conditional entry checks English only. Replace a constructor missing a product locale.
    await polyfills[name]();
  }
  // FormatJS uses the first registered locale as its fallback.
  for (const load of data) {
    try {
      await load();
    } catch (error) {
      warn(error);
    }
  }
}

export async function installIntl(
  locales: readonly string[],
  loaders: IntlLoaders,
  warn: (error: unknown) => void,
): Promise<void> {
  let warned = false;
  const warnOnce = (error: unknown) => {
    warned = true;
    warn(error);
  };
  const install = (name: IntlFormat) =>
    installFormat(name, locales, loaders[name], warnOnce).catch(warnOnce);
  await installCanonicalLocales().catch(warnOnce);
  await installLocale().catch(warnOnce);
  await install('PluralRules');
  await Promise.all([
    install('ListFormat'),
    install('RelativeTimeFormat'),
    install('DisplayNames'),
  ]);
  // A locale with no data (no loaders, or a map made for other languages) silently falls back to English.
  const missing = locales.filter(
    (locale) => !intlFormats.every((f) => supportsLocales(f, [locale])),
  );
  if (missing.length > 0 && !warned) {
    warn(
      new Error(
        `Intl locale data is missing for ${missing.join(', ')}: pass intlLoaders to createAppShell, made by pnpm ape i18n generate`,
      ),
    );
  }
}
