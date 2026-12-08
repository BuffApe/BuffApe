// The console's and the studio's languages load one file per language, on demand: English is in
// the bundle, each other language has its own loader, and a missing or failed one reads English.
import { CONSOLE_LANGUAGES, createI18n, loadLanguage } from '@buffcore/i18n';
import { describe, expect, it } from 'vitest';
import { studioCatalog, studioEnglish } from '../workbench/studio/i18n/index.ts';
import { studioLanguages } from '../workbench/studio/i18n/lang/index.ts';
import { adminCatalog, adminEnglish } from './index.ts';
import { adminLanguages } from './lang/index.ts';

const others = CONSOLE_LANGUAGES.filter((code) => code !== 'en');

describe('the language loaders', () => {
  it('has one loader per language besides English, in the console and the studio', () => {
    expect(Object.keys(adminLanguages).sort()).toEqual([...others].sort());
    expect(Object.keys(studioLanguages).sort()).toEqual([...others].sort());
  });

  it('loads each language as plain messages, Spanish as the catalog tests read', async () => {
    for (const code of others) {
      const [admin, studio] = await Promise.all([
        adminLanguages[code]?.(),
        studioLanguages[code]?.(),
      ]);
      expect(typeof admin?.default).toBe('object');
      expect(typeof studio?.default).toBe('object');
    }
    expect((await adminLanguages.es?.())?.default).toEqual(adminCatalog.es);
    expect((await studioLanguages.es?.())?.default).toEqual(studioCatalog.es);
    expect(adminCatalog.en).toBe(adminEnglish);
    expect(studioCatalog.en).toBe(studioEnglish);
  });

  it('reads Spanish once loaded, and English for a language with no strings yet', async () => {
    const i18n = createI18n({ catalogs: [{ en: adminEnglish }, { en: studioEnglish }] });
    const key = 'admin.dev.language';
    const english = i18n.t('en', key);
    await loadLanguage(i18n, 'es', [adminLanguages, studioLanguages]);
    expect(i18n.t('es', key)).toBe(adminCatalog.es?.[key]);
    expect(i18n.t('es', key)).not.toBe(english);
    // A stub, so the test stays true once Japanese has its own strings.
    const empty = { ja: async () => ({ default: {} }) };
    await loadLanguage(i18n, 'ja', [empty]);
    expect(i18n.instance.language).toBe('ja');
    expect(i18n.t('ja', key)).toBe(english);
  });

  it('reads zh-CN and pt-BR from the zh and pt loaders', async () => {
    const asked: string[] = [];
    const spy = Object.fromEntries(
      others.map((code) => [
        code,
        async () => {
          asked.push(code);
          return { default: {} };
        },
      ]),
    );
    const i18n = createI18n({ catalogs: [{ en: adminEnglish }] });
    await loadLanguage(i18n, 'zh-CN', [spy]);
    await loadLanguage(i18n, 'pt-BR', [spy]);
    expect(asked).toEqual(['zh', 'pt']);
  });
});
