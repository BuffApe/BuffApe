// Which of the nine a person reads, and BuffCore's own strings loaded one language at a time.
import { describe, expect, it } from 'vitest';
import { coreCatalog } from './core.ts';
import { createI18n } from './i18n.ts';
import { coreLanguages } from './lang/index.ts';
import { CONSOLE_LANGUAGES, loadLanguage, personLanguage } from './languages.ts';

describe('personLanguage', () => {
  it('takes the saved choice, then the member locale, then the browser', () => {
    expect(personLanguage('ja', 'fr', ['es-MX'])).toBe('ja');
    expect(personLanguage(undefined, 'fr-CA', ['es-MX'])).toBe('fr');
    expect(personLanguage(null, null, ['de-DE', 'pt-BR'])).toBe('pt');
  });

  it('skips a language outside the nine and maps regional codes to base files', () => {
    expect(personLanguage('de', 'zh-CN', ['en-US'])).toBe('zh');
    expect(personLanguage('de', undefined, ['it'])).toBe('en');
    expect(personLanguage()).toBe('en');
  });
});

describe('coreLanguages', () => {
  const added = CONSOLE_LANGUAGES.filter((code) => code !== 'en' && code !== 'es');

  it('has one loader per language besides the built-in English and Spanish', async () => {
    expect(Object.keys(coreLanguages).sort()).toEqual([...added].sort());
    for (const code of added)
      expect(typeof (await coreLanguages[code]?.())?.default).toBe('object');
  });

  it("reads the same locales/<code>.json the server's coreCatalog holds, empty ones left out", async () => {
    for (const code of added) {
      const messages = (await coreLanguages[code]?.())?.default ?? {};
      if (Object.keys(messages).length === 0) expect(coreCatalog[code]).toBeUndefined();
      else expect(messages).toEqual(coreCatalog[code]);
    }
    expect(Object.keys(coreCatalog)).toEqual(expect.arrayContaining(['en', 'es']));
  });

  it('keeps Spanish built into createI18n and a new language English until it loads', async () => {
    const i18n = createI18n();
    expect(i18n.locales).toEqual(['en', 'es']);
    expect(i18n.t('es', 'core.errors.notFound')).toBe(coreCatalog.es?.['core.errors.notFound']);
    expect(i18n.t('es', 'core.errors.notFound')).not.toBe(coreCatalog.en?.['core.errors.notFound']);
    // A language with no strings yet reads English, never a key (a stub, as Japanese has strings).
    await loadLanguage(i18n, 'ja', [{ ja: async () => ({ default: {} }) }]);
    expect(i18n.t('ja', 'core.errors.notFound')).toBe(coreCatalog.en?.['core.errors.notFound']);
  });
});
