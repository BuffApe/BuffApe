// Locales in public paths (content.md, plan answer 6): the product's first language has no prefix;
// every other is under `/<locale>/`, in lower case (`/es/docs/install`, `/pt-br/docs/install`).
import type { App } from '@buffcore/server';

/** The product's languages: the default first. */
export function siteLocales(app: Pick<App, 'product'>): {
  fallback: string;
  all: readonly string[];
} {
  const all = app.product.locales.length ? app.product.locales : ['en'];
  return { fallback: all[0] as string, all };
}

const code = (locale: string) => locale.toLowerCase();

/** A request's path split into its language and the record's path (`/es/docs/x` → es, `/docs/x`). */
export function splitLocale(app: App, path: string): { locale: string; path: string } {
  const { fallback, all } = siteLocales(app);
  const first = path.split('/')[1] as string;
  const locale = all.find((l) => l !== fallback && code(l) === first);
  if (!locale) return { locale: fallback, path };
  const rest = path.slice(first.length + 1);
  return { locale, path: rest || '/' };
}

/** A record's path as a reader asks for it in `locale`. */
export function localePath(app: App, locale: string, path: string): string {
  if (locale === siteLocales(app).fallback) return path;
  return `/${code(locale)}${path === '/' ? '' : path}`;
}

/**
 * Where pages are served: the product's address, which the admin console shares (`APE_ADMIN_URL`;
 * in production it is `APE_API_URL` too, and in development the admin's server sends pages to the
 * API). Not `APE_APP_URL`, the web app's own port. Unset, the API's address; neither, none.
 */
export function pagesOrigin(env: Partial<Pick<App['env'], 'APE_ADMIN_URL' | 'APE_API_URL'>>) {
  return env.APE_ADMIN_URL || env.APE_API_URL || null;
}

/** An absolute URL for a path on the product's address (canonical and `hreflang` need one). */
export function absolute(app: Pick<App, 'env'>, path: string): string {
  const origin = pagesOrigin(app.env);
  return origin ? new URL(path, origin).href : path;
}

/** Whether a language is written right to left. */
export { isRtl } from '@buffcore/i18n';

/** A language's name in another language (`es` in `en` is "Spanish"), or its code. */
export function languageName(locale: string, inLocale: string): string {
  try {
    return new Intl.DisplayNames([inLocale], { type: 'language' }).of(locale) as string;
  } catch {
    return locale;
  }
}
