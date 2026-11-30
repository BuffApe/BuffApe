export const intlFormats = [
  'PluralRules',
  'ListFormat',
  'RelativeTimeFormat',
  'DisplayNames',
] as const;
export type IntlFormat = (typeof intlFormats)[number];

export function hasCanonicalLocales(): boolean {
  try {
    return Intl.getCanonicalLocales('EN')[0] === 'en';
  } catch {
    return false;
  }
}

export function hasLocale(): boolean {
  try {
    return new Intl.Locale('en').maximize().language === 'en';
  } catch {
    return false;
  }
}

export function supportsLocales(format: IntlFormat, locales: readonly string[]): boolean {
  try {
    const formatter = Intl[format];
    return (
      typeof formatter === 'function' &&
      locales.every((locale) => formatter.supportedLocalesOf(locale).length > 0)
    );
  } catch {
    return false;
  }
}

export function hasIntl(locales: readonly string[]): boolean {
  return (
    hasCanonicalLocales() &&
    hasLocale() &&
    intlFormats.every((name) => supportsLocales(name, locales))
  );
}
