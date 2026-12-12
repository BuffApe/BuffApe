// @vitest-environment jsdom
// The navigation screen wired to its routes: "Publish menus" saves each changed menu at the
// revision it read; "Make a menu" starts a language's menus from the default language's, banner
// included; a stale save is refused, says so, drops that menu's changes and keeps the other's.
import { adminCatalog } from '@buffcore/admin-shell/catalogs';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { ApiCallError } from '@buffcore/sdk';
import { QueryClient, QueryClientProvider } from '@buffcore/sdk/react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../i18n/en.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const R = (c: string) => c.repeat(32);
const banner = { text: 'Version 2 is out.' };
const menus = [
  {
    key: 'top',
    locale: 'en',
    revision: R('a'),
    navigation: { links: [{ label: 'Blog', href: '/blog' }], banner },
    updatedAt: '2026-12-10T09:00:00.000Z',
  },
  {
    key: 'footer',
    locale: 'en',
    revision: R('b'),
    navigation: { links: [{ label: 'Privacy', href: '/privacy' }] },
    updatedAt: '2026-12-10T09:00:00.000Z',
  },
];
const stale = new ApiCallError(409, {
  code: 'menu_stale',
  messageKey: 'publish.errors.menuStale',
  message: 'Someone changed this menu since you opened it. Reload it and try again.',
});
let refuse: string | null = null;
let none = false;
const saves: { key: string; locale: string; revision: string | null; navigation: unknown }[] = [];
const api = {
  locale: () => 'en',
  call: vi.fn(
    async (route: { name: string }, input: { query?: { locale?: string }; body?: never }) => {
      if (route.name === 'get_navigation') {
        const locale = input.query?.locale ?? 'en';
        return {
          locale,
          fallback: 'en',
          locales: ['en', 'es'],
          menus: none ? [] : menus,
          targets: [],
        };
      }
      if (route.name === 'list_records') return { items: [], nextCursor: null };
      const body = input.body as unknown as (typeof saves)[number];
      if (body.key === refuse) throw stale;
      saves.push(body);
      return { ...body, revision: R('c'), updatedAt: '2026-12-10T10:00:00.000Z' };
    },
  ),
};
vi.mock('@buffcore/admin-shell', async (load) => ({
  ...(await load<object>()),
  useAdmin: () => ({ api, me: { user: { id: 'u1', name: 'Ana' } } }),
}));
const { NavScreen } = await import('./NavScreen.tsx');

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement;
beforeEach(() => {
  saves.length = 0;
  refuse = null;
  none = false;
  mount();
});
function mount() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const translator = createI18n({ catalogs: [adminCatalog, { en }], locale: 'en' });
  act(() =>
    root?.render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider translator={translator}>
          <NavScreen />
        </I18nProvider>
      </QueryClientProvider>,
    ),
  );
}
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
});
const settle = () => act(() => new Promise((r) => setTimeout(r, 20)));
const button = (name: string) =>
  [...host.querySelectorAll('button')].find(
    (b) => b.textContent?.includes(name) || b.getAttribute('aria-label') === name,
  ) as HTMLButtonElement;
const click = async (name: string) => {
  await act(async () => button(name).click());
  await settle();
};

describe('the navigation screen', () => {
  it('keeps Publish menus off, with no badge, while nothing has changed', async () => {
    act(() => root?.unmount());
    none = true;
    mount();
    await settle();
    expect(host.textContent).toContain('No links yet.');
    expect(host.textContent).not.toContain('Changes not live');
    expect(button('Publish menus').disabled).toBe(true);
    expect(saves).toEqual([]);
  });

  it('cuts a long address to one line, the whole in its title', async () => {
    await settle();
    const to = [...host.querySelectorAll('span[title]')].find((s) => s.textContent === '/privacy');
    expect(to?.getAttribute('title')).toBe('/privacy');
    expect((to as HTMLElement).style.textOverflow).toBe('ellipsis');
  });

  it('saves each changed menu at the revision it read', async () => {
    await settle();
    expect(button('Publish menus').disabled).toBe(true);
    await click('Rename Privacy');
    await click('Remove');
    await click('Publish menus');
    expect(saves).toEqual([
      { key: 'footer', locale: 'en', revision: R('b'), navigation: { links: [] } },
    ]);
    expect(button('Publish menus').disabled).toBe(true);
  });

  it('makes a language’s menus from the default language’s, banner included', async () => {
    await settle();
    const select = host.querySelector('select') as HTMLSelectElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(
        select,
        'es',
      );
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
    expect(host.textContent).toContain('uses the');
    await click('Make a menu for');
    await click('Publish menus');
    expect(saves).toEqual([
      { key: 'top', locale: 'es', revision: null, navigation: menus[0]?.navigation },
      { key: 'footer', locale: 'es', revision: null, navigation: menus[1]?.navigation },
    ]);
  });

  it('says a save was stale, and keeps the other menu’s changes', async () => {
    await settle();
    refuse = 'top';
    await click('Rename Blog');
    await click('Remove');
    await click('Rename Privacy');
    await click('Remove');
    await click('Publish menus');
    expect(saves).toEqual([]);
    expect(host.textContent).toContain('Someone changed this menu');
    // The top bar goes back to what is saved; the footer keeps its change, waiting.
    expect(host.textContent).toContain('Blog');
    expect(host.textContent).not.toContain('Privacy');
    expect(host.textContent).toContain('Changes not live');
    refuse = null;
    await click('Publish menus');
    expect(saves).toEqual([
      { key: 'footer', locale: 'en', revision: R('b'), navigation: { links: [] } },
    ]);
  });
});
