// The real console loads a language beyond English and Spanish for itself and its extensions:
// a made-up string in each French file shows in the rail of a console read in French.
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./i18n/lang/fr.ts', () => ({ default: { 'admin.rail.overview': 'Aperçu inventé' } }));

const { createAdmin } = await import('./admin.tsx');
const { Page } = await import('./components/Page.tsx');
const { defineAdminExtension } = await import('./extensions.ts');
const { fakeFetch, owner, product } = await import('./test/helpers.tsx');

const extension = defineAdminExtension({
  key: 'demo',
  sections: [
    {
      key: 'demo',
      items: [{ key: 'first', path: '/ext/demo', label: 'demo.first', screen: () => <Page /> }],
    },
  ],
  catalog: { en: { 'demo.first': 'First' } },
  languages: {
    // A string outside the extension's key is left out: it never replaces the console's.
    fr: async () => ({
      default: { 'demo.first': 'Premier inventé', 'admin.rail.contentItems': 'Volé' },
    }),
  },
});

afterEach(() => localStorage.clear());

describe("the console's and its extensions' strings in a language loaded on demand", () => {
  it('shows both in the language the person chose', async () => {
    window.history.replaceState(null, '', '/overview');
    // The person's choice, saved in this browser by the console's language picker.
    localStorage.setItem('ape.admin.locale', 'fr');
    const api = fakeFetch({
      'GET /v1/me': () => ({ body: owner }),
    });
    const Admin = createAdmin({
      apiUrl: 'http://api.test',
      product,
      fetch: api.fetch,
      extensions: [extension],
    });
    render(<Admin />);
    expect(await screen.findByRole('button', { name: 'Aperçu inventé' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Premier inventé' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Items' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Volé' })).toBeNull();
  });

  it("shows the member's saved language when this browser saved none", async () => {
    window.history.replaceState(null, '', '/overview');
    const french = { ...owner, user: { ...owner.user, locale: 'fr' } };
    const api = fakeFetch({ 'GET /v1/me': () => ({ body: french }) });
    const Admin = createAdmin({ apiUrl: 'http://api.test', product, fetch: api.fetch });
    render(<Admin />);
    expect(await screen.findByRole('button', { name: 'Aperçu inventé' })).toBeTruthy();
  });
});
