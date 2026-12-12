// @vitest-environment jsdom
// The console's starter notice: shown once the studio made starter drafts, with a link to them;
// closing it tells the server, which never lists that piece again; nothing new shows nothing.
import { adminCatalog } from '@buffcore/admin-shell/catalogs';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { QueryClient, QueryClientProvider } from '@buffcore/sdk/react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '../admin/i18n/en.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let pending = [
  {
    piece: 'blog',
    at: '2026-12-10T09:00:00.000Z',
    made: [
      { itemId: 'a', title: 'Post', path: '/blog/post', template: 'Post' },
      { itemId: 'b', title: 'Post 2', path: '/blog/post-2', template: 'Post' },
    ],
  },
];
const closed: string[] = [];
const api = {
  locale: () => 'en',
  call: vi.fn(async (route: { name: string }, input: { body?: { piece: string } }) => {
    if (route.name === 'get_starters') return { starters: pending };
    closed.push(input.body?.piece ?? '');
    pending = [];
    return { ok: true };
  }),
};
vi.mock('@buffcore/admin-shell', async (load) => ({
  ...(await load<object>()),
  useAdmin: () => ({ api }),
}));
const { StarterNotice } = await import('./StarterNotice.tsx');

let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => act(() => root?.unmount()));

describe('the starter notice', () => {
  it('says the drafts were made, opens them, and never shows again once closed', async () => {
    const onOpen = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    const translator = createI18n({ catalogs: [adminCatalog, { en }], locale: 'en' });
    act(() =>
      root?.render(
        <QueryClientProvider client={new QueryClient()}>
          <I18nProvider translator={translator}>
            <StarterNotice onOpen={onOpen} />
          </I18nProvider>
        </QueryClientProvider>,
      ),
    );
    await vi.waitFor(() => expect(host.textContent).toContain('2 starter drafts were made'));
    expect(host.textContent).toContain('from the Post template');
    const button = (name: string) =>
      [...host.querySelectorAll('button')].find(
        (b) => b.textContent === name || b.getAttribute('aria-label') === name,
      );
    act(() => button('Open the drafts')?.click());
    expect(onOpen).toHaveBeenCalled();
    act(() => button('Got it')?.click());
    await vi.waitFor(() => expect(host.textContent).toBe(''));
    expect(closed).toEqual(['blog']);
  });
});
