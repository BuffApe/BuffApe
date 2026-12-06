import { describe, expect, it } from 'vitest';
import { requestLocale } from './request-locale.ts';

const product = ['en', 'es'];
const dev = ['en', 'es', 'en-XA', 'ar-XB'];
const both = (locale: string, words = locale) => ({ locale, words });

describe('the request’s language', () => {
  it('is the best of the product’s languages for Accept-Language, else the first', () => {
    expect(requestLocale('es-MX,es;q=0.9', undefined, product, dev)).toEqual(both('es'));
    expect(requestLocale('tlh', undefined, product, dev)).toEqual(both('en'));
    expect(requestLocale(undefined, undefined, product, dev)).toEqual(both('en'));
  });

  it('is the signed-in person’s own before the header', () => {
    expect(requestLocale('es', 'en', product, dev)).toEqual(both('en'));
  });

  it('serves words in a pseudo-locale asked for first, but keeps the real language', () => {
    expect(requestLocale('en-XA', 'es', product, dev)).toEqual(both('es', 'en-XA'));
    expect(requestLocale('ar-xb, en;q=0.5', undefined, product, dev)).toEqual(both('en', 'ar-XB'));
    // In production the pseudo-locales don't exist: English, as before.
    expect(requestLocale('en-XA', undefined, product, product)).toEqual(both('en'));
  });
});
