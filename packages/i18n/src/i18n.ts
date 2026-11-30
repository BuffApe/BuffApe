import i18next, { type i18n as I18next } from 'i18next';
import ICU from 'i18next-icu';
import { z } from 'zod';
import { type Catalog, type Messages, mergeCatalogs } from './catalog.ts';
import coreEn from './core.en.ts';
import { baseLanguage, fallbackChain, PSEUDO_LOCALES } from './locale.ts';
import coreEs from './locales/es.json' with { type: 'json' };
import { pseudoCatalog } from './pseudo.ts';

/** BuffCore's own strings (errors, validation), in English and Spanish. Products may override any. */
export const coreCatalog: Catalog = { en: coreEn, es: coreEs };

export type T = (key: string, values?: Record<string, unknown>) => string;

export interface Translator {
  /** Translate in a given locale: `t('es-US', 'core.errors.notFound')`. */
  t(locale: string, key: string, values?: Record<string, unknown>): string;
  /** A `t` bound to one locale, e.g. the request's. */
  forLocale(locale: string): T;
  /** The underlying i18next instance (for react-i18next). */
  instance: I18next;
  /** Locales with a catalog, pseudo-locales included when on. */
  locales: string[];
}

export interface I18nOptions {
  /** Module and product catalogs. The core catalog is always first. */
  catalogs?: readonly Catalog[];
  /** Add `en-XA` and `ar-XB`, generated from English (development and tests). */
  pseudo?: boolean;
  /** The starting language for React clients. */
  locale?: string;
}

export function createI18n({
  catalogs = [],
  pseudo = false,
  locale = 'en',
}: I18nOptions = {}): Translator {
  const merged = mergeCatalogs([coreCatalog, ...catalogs]);
  if (pseudo) {
    const english: Messages = merged.en ?? {};
    for (const p of PSEUDO_LOCALES) merged[p] = pseudoCatalog(english, p);
  }
  const resources = Object.fromEntries(
    Object.entries(merged).map(([lng, messages]) => [lng, { translation: messages }]),
  );
  const instance = i18next.createInstance();
  instance.use(new ICU()).init({
    resources,
    lng: locale,
    fallbackLng: (code: string) => fallbackChain(code).slice(1),
    keySeparator: false,
    nsSeparator: false,
    initAsync: false,
    returnNull: false,
    interpolation: { escapeValue: false },
  });
  const forLocale = (lng: string): T => {
    const fixed = instance.getFixedT(lng);
    return (key, values) => fixed(key, values ?? {}) as string;
  };
  return {
    t: (lng, key, values) => forLocale(lng)(key, values),
    forLocale,
    instance,
    locales: Object.keys(merged),
  };
}

/** Zod's own validation messages in the reader's language (English when Zod has none). */
export function validationErrors(locale: string): z.core.$ZodErrorMap {
  const factories = z.locales as unknown as Record<
    string,
    (() => { localeError: z.core.$ZodErrorMap }) | undefined
  >;
  const factory = factories[baseLanguage(locale)] ?? z.locales.en;
  return factory().localeError;
}
