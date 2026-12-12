import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { type AdminOptions, createAdmin } from './admin.tsx';
import { Page } from './components/Page.tsx';
import { defineAdminExtension } from './extensions.ts';
import type { AdminSection } from './registry.ts';
import { fakeFetch, owner, product } from './test/helpers.tsx';

const extension = defineAdminExtension({
  key: 'demo',
  sections: [
    {
      key: 'demo',
      items: [
        { key: 'first', path: '/ext/demo', label: 'demo.first', screen: () => <Page /> },
        { key: 'second', path: '/ext/demo/second', label: 'demo.second', screen: () => <Page /> },
      ],
    },
    {
      key: 'demo-later',
      items: [
        { key: 'later', path: '/ext/demo/later', label: 'demo.later', screen: () => <Page /> },
      ],
    },
  ],
  catalog: { en: { 'demo.first': 'First', 'demo.second': 'Second', 'demo.later': 'Later' } },
});

const sections: readonly AdminSection[] = [
  {
    key: 'work',
    items: [{ key: 'work', path: '/work', label: 'product.work', screen: () => <Page /> }],
  },
  {
    key: 'home',
    items: [
      {
        key: 'home',
        path: '/home',
        label: 'product.home',
        shown: (me) => me.operator?.roles.includes('owner') ?? false,
        screen: () => <Page />,
      },
    ],
  },
];
const productHome = {
  home: 'home',
  sections,
  catalogs: [{ en: { 'product.home': 'Home', 'product.work': 'Work' } }],
};
const operator = { ...owner, operator: { ...owner.operator, roles: ['support'] } };

function start(options: Partial<AdminOptions>, path = '/', me = owner) {
  window.history.replaceState(null, '', path);
  const api = fakeFetch({ 'GET /v1/me': () => ({ body: me }) });
  const Admin = createAdmin({
    apiUrl: 'http://api.test',
    product,
    fetch: api.fetch,
    extensions: [extension],
    ...options,
  });
  render(<Admin />);
}

describe('createAdmin home', () => {
  it('opens the Owner-only product home first and keeps a separate Overview entry', async () => {
    start(productHome);
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeTruthy();
    await waitFor(() => expect(location.pathname).toBe('/home'));
    const rail = screen.getByRole('navigation', { name: 'Console' });
    expect(within(rail).getAllByRole('button')[0]?.textContent).toBe('Home');
    expect(within(rail).getAllByRole('button', { name: 'Home' })).toHaveLength(1);
    fireEvent.click(within(rail).getByRole('button', { name: 'Overview' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeTruthy();
    expect(location.pathname).toBe('/overview');
  });

  it('opens a direct link to Overview with a product home', async () => {
    start(productHome, '/overview');
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeTruthy();
    expect(location.pathname).toBe('/overview');
  });

  it('opens the next permitted section and hides Home for another operator', async () => {
    start(productHome, '/', operator);
    expect(await screen.findByRole('heading', { level: 1, name: 'Work' })).toBeTruthy();
    await waitFor(() => expect(location.pathname).toBe('/work'));
    const rail = screen.getByRole('navigation', { name: 'Console' });
    expect(within(rail).queryByRole('button', { name: 'Home' })).toBeNull();
    expect(within(rail).getByRole('button', { name: 'Work' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('uses the first permitted screen within the selected product section', async () => {
    start(
      {
        ...productHome,
        sections: [
          ...sections.slice(0, 1),
          {
            key: 'home',
            items: [
              {
                key: 'private',
                path: '/home',
                label: 'product.home',
                roles: ['owner'],
                screen: () => <Page />,
              },
              { key: 'work', path: '/home/work', label: 'product.work', screen: () => <Page /> },
            ],
          },
        ],
      },
      '/',
      operator,
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Work' })).toBeTruthy();
    await waitFor(() => expect(location.pathname).toBe('/home/work'));
  });

  it.each([
    [
      'en',
      'Admin home "home" names both a product section and an extension. Rename one or choose another home.',
    ],
    // Other languages load after creation, so a builder's mistake found while creating reads in
    // English whatever the saved language.
    [
      'es',
      'Admin home "home" names both a product section and an extension. Rename one or choose another home.',
    ],
  ])('refuses an ambiguous key during creation with %s saved', (locale, message) => {
    localStorage.setItem('ape.admin.locale', locale);
    expect(() =>
      createAdmin({
        apiUrl: 'http://api.test',
        product,
        ...productHome,
        extensions: [{ key: 'home', sections: [{ key: 'home-tools', items: [] }] }],
      }),
    ).toThrow(message);
  });

  it('explains an ambiguous home even when its section key is duplicated', () => {
    expect(() =>
      createAdmin({
        apiUrl: 'http://api.test',
        product,
        ...productHome,
        extensions: [{ key: 'home', sections: [{ key: 'home', items: [] }] }],
      }),
    ).toThrow('Admin home "home" names both a product section and an extension.');
  });

  it('treats an empty home as the fallback even if an empty key is registered', async () => {
    start({
      ...productHome,
      home: '',
      sections: [{ key: '', items: sections[1]?.items ?? [] }],
      extensions: [{ key: '' }],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeTruthy();
    expect(location.pathname).toBe('/');
  });

  it('opens the first screen of the first section and keeps Overview reachable', async () => {
    start({ home: 'demo' });
    expect(await screen.findByRole('heading', { level: 1, name: 'First' })).toBeTruthy();
    await waitFor(() => expect(location.pathname).toBe('/ext/demo'));
    const rail = screen.getByRole('navigation', { name: 'Console' });
    fireEvent.click(within(rail).getByRole('button', { name: 'Overview' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeTruthy();
    expect(location.pathname).toBe('/overview');
    fireEvent.click(within(rail).getByRole('button', { name: 'First' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'First' })).toBeTruthy();
  });

  it.each([
    {},
    { home: '' },
    { home: 'unknown' },
    { home: 'unknown', sections },
    { home: 'home', sections: [{ key: 'home', items: [] }] },
    { home: 'demo', extensions: [{ key: 'demo' }] },
    { home: 'demo', extensions: [{ key: 'demo', sections: [] }] },
    { home: 'demo', extensions: [{ key: 'demo', sections: [{ key: 'demo', items: [] }] }] },
  ])('opens Overview when no home screen exists: %j', async (options) => {
    start(options);
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeTruthy();
    expect(location.pathname).toBe('/');
  });

  it('preserves a direct link to another screen', async () => {
    start({ home: 'demo' }, '/ext/demo/second');
    expect(await screen.findByRole('heading', { level: 1, name: 'Second' })).toBeTruthy();
    expect(location.pathname).toBe('/ext/demo/second');
  });

  it('keeps the normal role check on the home screen', async () => {
    start({
      home: 'demo',
      extensions: [
        {
          ...extension,
          sections: [
            {
              key: 'demo',
              items: [
                {
                  ...extension.sections?.[0]?.items[0],
                  key: 'first',
                  path: '/ext/demo',
                  label: 'demo.first',
                  screen: () => <Page />,
                  shown: () => false,
                },
              ],
            },
          ],
        },
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeTruthy();
    expect(location.pathname).toBe('/overview');
    expect(screen.queryByRole('button', { name: 'First' })).toBeNull();
  });

  it("opens at /app when a package answers the product's root, and goes there from /", async () => {
    start({ product: { ...product, root: 'site' } }, '/app');
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeTruthy();
    expect(location.pathname).toBe('/app');
    const rail = screen.getByRole('navigation', { name: 'Console' });
    fireEvent.click(within(rail).getAllByRole('button')[1] as HTMLElement);
    fireEvent.click(within(rail).getByRole('button', { name: 'Overview' }));
    await waitFor(() => expect(location.pathname).toBe('/app'));
  });

  it('sends / to the Overview at /app inside the console', async () => {
    start({ product: { ...product, root: 'site' } }, '/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeTruthy();
    await waitFor(() => expect(location.pathname).toBe('/app'));
  });

  it("opens the product's home at /app as at /, with a package at the root", async () => {
    start({ ...productHome, product: { ...product, root: 'site' } }, '/app');
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeTruthy();
    await waitFor(() => expect(location.pathname).toBe('/home'));
  });

  it('sends another operator at /app to their first permitted screen, as at /', async () => {
    start({ ...productHome, product: { ...product, root: 'site' } }, '/app', operator);
    expect(await screen.findByRole('heading', { level: 1, name: 'Work' })).toBeTruthy();
    await waitFor(() => expect(location.pathname).toBe('/work'));
  });

  it('keeps the Overview at / without one', async () => {
    start({}, '/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeTruthy();
    expect(location.pathname).toBe('/');
  });
});
