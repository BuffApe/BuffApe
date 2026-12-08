import { describe, expect, it, vi } from 'vitest';
import { checkStrings } from './coverage.ts';
import { formatDateTime, formatNumber } from './format.ts';
import { createI18n } from './i18n.ts';
import {
  CONSOLE_LANGUAGES,
  fileCode,
  keyedLanguages,
  type LanguageLoaders,
  languageName,
  languagesWithStrings,
  loadLanguage,
  shownCode,
  switchLanguage,
} from './languages.ts';
import { fallbackChain } from './locale.ts';
import { pseudoLocalize } from './pseudo.ts';

const en = { 'demo.hello': 'Hello', 'demo.bye': 'Goodbye', 'demo.count': '{count} items' };

describe('the nine languages', () => {
  it('lists English first and each base file code once', () => {
    expect(CONSOLE_LANGUAGES).toEqual(['en', 'zh', 'ja', 'ko', 'es', 'fr', 'pt', 'tr', 'ru']);
  });

  it('shows zh and pt by their regional codes and reads those codes as the base files', () => {
    expect(shownCode('zh')).toBe('zh-CN');
    expect(shownCode('pt')).toBe('pt-BR');
    expect(shownCode('ja')).toBe('ja');
    expect(fileCode('zh-CN')).toBe('zh');
    expect(fileCode('pt-BR')).toBe('pt');
    expect(fileCode('zh-cn')).toBe('zh');
    expect(fileCode('fr-CA')).toBe('fr-CA');
    expect(fileCode('pt-PT')).toBe('pt-PT');
    expect(fileCode('ja')).toBe('ja');
  });

  it('names a language in plain English words', () => {
    expect(languageName('ja')).toBe('Japanese');
    expect(languageName('zh')).toBe('Simplified Chinese');
    expect(languageName('pt')).toBe('Brazilian Portuguese');
    expect(languageName('ja', 'es')).toBe('japonés');
    expect(languageName('ru')).toBe('Russian');
    expect(languageName('not a code!')).toBe('not a code!');
  });

  it('falls back per key along fr-CA, fr, en', () => {
    expect(fallbackChain('fr-CA')).toEqual(['fr-CA', 'fr', 'en']);
  });
});

describe('languagesWithStrings', () => {
  it('keeps each language that has strings and leaves out the empty ones', () => {
    const filled = languagesWithStrings({ fr: { 'a.b': 'Bonjour' }, ja: {}, ko: {} });
    expect(filled).toEqual({ fr: { 'a.b': 'Bonjour' } });
    expect(languagesWithStrings({ ru: {} })).toEqual({});
  });
});

describe('numbers and times in a language loaded on demand', () => {
  it("formats in the reader's locale, a time in the zone asked for", () => {
    expect(formatNumber('fr', 1234.5)).toMatch(/^1\s234,5$/);
    expect(formatDateTime('en', '2026-12-07T18:30:00Z', 'UTC')).toContain('6:30');
  });
});

describe('keyedLanguages', () => {
  it("keeps an extension's own strings and names the others", async () => {
    const stray: string[] = [];
    const loaders = keyedLanguages(
      'notes',
      {
        fr: () =>
          Promise.resolve({ default: { 'notes.title': 'Notes', 'shell.signIn.title': 'X' } }),
      },
      (message) => stray.push(message),
    );
    expect((await loaders.fr?.())?.default).toEqual({ 'notes.title': 'Notes' });
    expect(stray).toEqual([
      'Extension "notes": strings shell.signIn.title must start with "notes.".',
    ]);
  });
});

describe('switchLanguage', () => {
  it('loads a language on demand when the tree has some, else switches at once', async () => {
    const translator = createI18n({ catalogs: [{ en: { 'a.b': 'Hello' } }] });
    const fr = { fr: () => Promise.resolve({ default: { 'a.b': 'Bonjour' } }) };
    await switchLanguage(translator.instance, 'fr', { translator, languages: [fr] });
    expect(translator.t('fr', 'a.b')).toBe('Bonjour');
    expect(translator.instance.language).toBe('fr');
    const plain = createI18n({ catalogs: [{ en: { 'a.b': 'Hello' } }] });
    await switchLanguage(plain.instance, 'fr', { translator: plain, languages: [] });
    expect(plain.instance.language).toBe('fr');
    expect(plain.t('fr', 'a.b')).toBe('Hello');
  });
});

describe('loadLanguage', () => {
  it('shows English while a language loads and its words once it arrives', async () => {
    const i18n = createI18n({ catalogs: [{ en }] });
    let arrive!: () => void;
    const loaders: LanguageLoaders = {
      fr: () =>
        new Promise((resolve) => {
          arrive = () => resolve({ default: { 'demo.hello': 'Bonjour' } });
        }),
    };
    const done = loadLanguage(i18n, 'fr', [loaders]);
    expect(i18n.t('fr', 'demo.hello')).toBe('Hello');
    arrive();
    expect(await done).toBe('fr');
    expect(i18n.instance.language).toBe('fr');
    expect(i18n.t('fr', 'demo.hello')).toBe('Bonjour');
    // A key the language lacks reads in English, never as the key.
    expect(i18n.t('fr', 'demo.bye')).toBe('Goodbye');
  });

  it('reads a regional file over its base file, and the base for what it lacks', async () => {
    const i18n = createI18n({ catalogs: [{ en }] });
    await loadLanguage(i18n, 'fr-CA', [
      {
        fr: async () => ({ default: { 'demo.hello': 'Bonjour', 'demo.bye': 'Au revoir' } }),
        'fr-CA': async () => ({ default: { 'demo.bye': 'Bye là' } }),
      },
    ]);
    expect(i18n.t('fr-CA', 'demo.hello')).toBe('Bonjour');
    expect(i18n.t('fr-CA', 'demo.bye')).toBe('Bye là');
    expect(i18n.t('fr-CA', 'demo.count', { count: 2 })).toBe('2 items');
  });

  it('stays in English when a language fails to load, and with no loader at all', async () => {
    const i18n = createI18n({ catalogs: [{ en }] });
    const failing = vi.fn(async () => {
      throw new Error('offline');
    });
    await loadLanguage(i18n, 'ja', [{ ja: failing }]);
    expect(failing).toHaveBeenCalled();
    expect(i18n.t('ja', 'demo.hello')).toBe('Hello');
    await loadLanguage(i18n, 'ko', []);
    expect(i18n.t('ko', 'demo.hello')).toBe('Hello');
  });

  it('never switches back to a language picked earlier that arrives late', async () => {
    const i18n = createI18n({ catalogs: [{ en }] });
    let arrive!: () => void;
    const slow = loadLanguage(i18n, 'fr', [
      {
        fr: () =>
          new Promise((resolve) => {
            arrive = () => resolve({ default: { 'demo.hello': 'Bonjour' } });
          }),
        es: async () => ({ default: { 'demo.hello': 'Hola' } }),
      },
    ]);
    const fast = loadLanguage(i18n, 'es', [
      { es: async () => ({ default: { 'demo.hello': 'Hola' } }) },
    ]);
    expect(await fast).toBe('es');
    arrive();
    expect(await slow).toBe('es');
    expect(i18n.instance.language).toBe('es');
  });

  it("keeps a product's own string over a loaded one", async () => {
    const i18n = createI18n({
      catalogs: [{ en, es: { 'demo.hello': 'Hola, producto' } }],
    });
    await loadLanguage(i18n, 'es', [{ es: async () => ({ default: { 'demo.hello': 'Hola' } }) }]);
    expect(i18n.t('es', 'demo.hello')).toBe('Hola, producto');
  });
});

describe('counting strings for a regional code', () => {
  it('reads zh-CN as the zh base file, and fr-CA as fr with its differences', () => {
    const merged = {
      en,
      zh: { 'demo.hello': '你好', 'demo.bye': '再见', 'demo.count': '{count} 项' },
      fr: { 'demo.hello': 'Bonjour', 'demo.bye': 'Au revoir' },
      'fr-CA': { 'demo.count': '{count} articles' },
    };
    const check = checkStrings(merged, ['en', 'zh-CN', 'fr-CA']);
    expect(check.problems).toEqual([]);
  });
});

describe('the CJK pseudo-locale', () => {
  it('writes wide characters, about a third longer, with placeholders intact', () => {
    const i18n = createI18n({ catalogs: [{ en }], pseudo: true });
    expect(i18n.locales).toContain('en-XC');
    const text = i18n.t('en-XC', 'demo.count', { count: 3 });
    // Six letters and one argument (counted as four): ten, and a third more is four.
    expect(text).toBe('［3　ｉｔｅｍｓ漢漢漢漢］');
    expect(fallbackChain('en-XC')).toEqual(['en-XC', 'en']);
    expect(pseudoLocalize('{count, plural, one {# day} other {# days}}', 'en-XC')).toContain(
      '#　ｄａｙｓ',
    );
  });
});
