// A language beyond English and Spanish reaches the modules through its own loader file
// (`lang/<code>.ts`, by module key): a made-up error in the (empty) French one is what a request
// in French reads, the way the server builds its translator and picks the request's language.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { defineProduct } from '@buffcore/config';
import { CONSOLE_LANGUAGES, createI18n, matchLocale } from '@buffcore/i18n';
import { coreCatalog } from '@buffcore/i18n/core';
import type { App } from '@buffcore/server';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

vi.mock('./lang/fr.ts', () => ({
  default: {
    identity: { 'identity.errors.partNotMovable': 'Erreur inventée.' },
    profiles: { 'profiles.made.up': 'Profil inventé' },
  },
}));

const { buffcoreModules } = await import('./index.ts');
const { profilesConfig } = await import('./profiles/config.ts');

const product = defineProduct({
  name: 'langs',
  buffcore: '0.2.0',
  platforms: ['web'],
  locales: ['en', 'es', 'fr'],
  features: [],
});
const modules = buffcoreModules(product);
// As `createApp` builds it (server/src/app.ts).
const i18n = createI18n({
  catalogs: [coreCatalog, ...modules.flatMap((m) => (m.catalog ? [m.catalog] : []))],
});
const key = 'identity.errors.partNotMovable';

describe("the modules' strings in a language loaded from its own file", () => {
  it('shows a module error in the request language, English for the keys it lacks', () => {
    // The request's language: Accept-Language matched to the product's (request-locale.ts).
    const locale = matchLocale('fr-FR,fr;q=0.9', product.locales);
    expect(locale).toBe('fr');
    expect(i18n.t(locale, key)).toBe('Erreur inventée.');
    expect(i18n.t(locale, 'identity.errors.partOfferInvalid')).toBe(
      i18n.t('en', 'identity.errors.partOfferInvalid'),
    );
  });

  it('keeps English and Spanish, and adds a language only to a module that has its strings', () => {
    expect(i18n.t('en', key)).toBe('This part cannot be moved to another account.');
    expect(i18n.t('es', key)).not.toBe(i18n.t('en', key));
    const catalogs = Object.fromEntries(modules.map((m) => [m.key, Object.keys(m.catalog ?? {})]));
    expect(catalogs.identity).toContain('fr');
    const nine: readonly string[] = CONSOLE_LANGUAGES;
    for (const [key, codes] of Object.entries(catalogs)) {
      for (const code of codes) expect(nine, `${key} ${code}`).toContain(code);
    }
  });

  it('loads every language file, filled or not, by module key', async () => {
    for (const code of CONSOLE_LANGUAGES.filter((c) => c !== 'en' && c !== 'es')) {
      const { default: byModule } = await import(`./lang/${code}.ts`);
      for (const key of Object.keys(byModule)) {
        // A module's key is its folder, beside its English strings.
        expect(
          existsSync(join(import.meta.dirname, key, 'locales', 'en.ts')),
          `${code} ${key}`,
        ).toBe(true);
      }
    }
  });

  it('keeps each module the same object, so a feature still finds its settings', () => {
    const settings = { displayPrefix: 'L', settings: z.object({}) };
    const withProfiles = defineProduct({ ...product, features: ['profiles'] });
    const on = buffcoreModules(withProfiles, { profiles: settings });
    expect(on.find((m) => m.key === 'profiles')?.catalog?.fr).toEqual({
      'profiles.made.up': 'Profil inventé',
    });
    expect(profilesConfig({ modules: on } as unknown as App)).toBe(settings);
  });
});
