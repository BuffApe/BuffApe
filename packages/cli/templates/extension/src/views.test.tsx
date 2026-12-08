import { adminCatalog } from '@buffcore/admin-shell/catalogs';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { {{Key}}View as AdminView } from './admin/{{Key}}View.tsx';
import adminEn from './admin/i18n/en.ts';
import adminEs from './admin/i18n/es.json' with { type: 'json' };
import { {{Key}}View as AppView } from './app/{{Key}}View.tsx';
import appEn from './app/i18n/en.ts';
import appEs from './app/i18n/es.json' with { type: 'json' };

const adminStrings = { en: adminEn, es: adminEs };
const appStrings = { en: appEn, es: appEs };

const html = (view: ReactNode, locale: string) => {
  const translator = createI18n({
    catalogs: [adminCatalog, adminStrings, appStrings],
    locale,
    pseudo: true,
  });
  return renderToStaticMarkup(<I18nProvider translator={translator}>{view}</I18nProvider>);
};

describe('{{key}} views', () => {
  it.each(['en', 'es'])('renders both views with their catalogs in %s', (locale) => {
    const title = locale === 'es' ? 'Elementos' : 'Items';
    const empty = locale === 'es' ? 'Aún no hay elementos.' : 'No items yet.';
    for (const View of [AdminView, AppView]) {
      const filled = html(<View items={[{ id: 'one', title: 'Sample' }]} />, locale);
      expect(filled).toContain(title);
      expect(filled).toContain('Sample');
      expect(html(<View items={[]} />, locale)).toContain(empty);
    }
  });

  it('uses catalogs for every word in en-XA', () => {
    const rendered =
      html(<AdminView items={[]} />, 'en-XA') + html(<AppView items={[]} />, 'en-XA');
    const words = rendered.replace(/<[^>]*>/g, ' ').replace(/&[^;]+;/g, ' ');
    expect(words).not.toMatch(/\b[A-Za-z]{3,}\b/);
  });
});
