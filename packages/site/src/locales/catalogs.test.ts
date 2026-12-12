// Every language site ships has every English string, with the same placeholders, and is
// translated; the console's catalog and loaders give the same words.
import { describe, expect, it } from 'vitest';
import admin, { catalog, languages as loaders } from '../admin/index.ts';
import en from './en.ts';
import es from './es.json' with { type: 'json' };
import { serverLanguages } from './lang/index.ts';

const languages: Record<string, Readonly<Record<string, string>>> = { es, ...serverLanguages };
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)[,}]/g)].map((m) => m[1]).sort();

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
      expect(copied.length, `${language}: ${copied.join(', ')}`).toBeLessThanOrEqual(1);
    });
  }

  it('gives the console the same words, each language loaded when picked', async () => {
    expect(admin).toEqual({ key: 'site', catalog, languages: loaders });
    expect(catalog).toEqual({ en, es });
    for (const [language, load] of Object.entries(loaders)) {
      expect((await load()).default).toEqual(serverLanguages[language]);
    }
  });
});
