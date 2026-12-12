// Every language the blog ships has every English string, with the same placeholders, and is
// translated: no language is a copy of the English.
import { describe, expect, it } from 'vitest';
import en from './en.ts';
import es from './es.json' with { type: 'json' };
import { serverLanguages } from './lang/index.ts';

const languages: Record<string, Readonly<Record<string, string>>> = { es, ...serverLanguages };
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)/g)].map((m) => m[1]).sort();

describe('the catalogs', () => {
  it('ship eight languages beside English', () => {
    expect(Object.keys(languages).sort()).toEqual(['es', 'fr', 'ja', 'ko', 'pt', 'ru', 'tr', 'zh']);
  });

  for (const [language, messages] of Object.entries(languages)) {
    it(`has every English key in ${language}, with its placeholders, translated`, () => {
      expect(Object.keys(messages).sort()).toEqual(Object.keys(en).sort());
      for (const [key, text] of Object.entries(en)) {
        expect(placeholders(messages[key] ?? ''), `${language} ${key}`).toEqual(placeholders(text));
      }
      const copied = Object.keys(en).filter(
        (key) => messages[key] === (en as Record<string, string>)[key],
      );
      // A word can be the same in two languages (French "Image", "Danger"); a catalog can't.
      expect(copied.length, `${language}: ${copied.join(', ')}`).toBeLessThanOrEqual(2);
    });
  }
});
