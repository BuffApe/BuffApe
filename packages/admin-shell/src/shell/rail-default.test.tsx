import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { operatorsV073Scenes } from '../../../../apps/playground/prototype/operators-v073.ts';
import { createAdmin } from '../admin.tsx';
import { adminCatalog } from '../i18n/index.ts';
import { fakeFetch, owner, product, renderIn } from '../test/helpers.tsx';
import { RailScene } from './scenes.tsx';

afterEach(() => vi.unstubAllGlobals());

function viewport(initial: number) {
  let width = initial;
  const listeners = new Set<(event: { matches: boolean }) => void>();
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      get matches() {
        return query === '(max-width: 639px)' && width < 640;
      },
      addEventListener: (_event: string, listener: (event: { matches: boolean }) => void) =>
        listeners.add(listener),
      removeEventListener: (_event: string, listener: (event: { matches: boolean }) => void) =>
        listeners.delete(listener),
    })),
  );
  return (next: number) =>
    act(() => {
      width = next;
      for (const listener of listeners) listener({ matches: false });
    });
}

function start() {
  window.history.replaceState(null, '', '/operations/errors');
  const api = fakeFetch({
    'GET /v1/me': () => ({ body: owner }),
    'GET /v1/admin/errors': () => ({ body: { items: [], nextCursor: null } }),
  });
  const Admin = createAdmin({ apiUrl: 'http://api.test', product, fetch: api.fetch });
  render(<Admin />);
}

describe('the rail starting choice', () => {
  it.each([
    [390, null, false],
    [390, 'open', true],
    [390, 'collapsed', false],
    [1440, null, true],
    [1440, 'collapsed', false],
    [639, null, false],
    [640, null, true],
  ] as const)('width %s, saved %s: expanded %s', async (width, saved, expanded) => {
    viewport(width);
    if (saved) localStorage.setItem('ape.admin.rail', saved);
    start();
    const toggle = await screen.findByRole('button', { name: /(?:Expand|Collapse) the menu/ });
    expect(toggle.getAttribute('aria-expanded')).toBe(String(expanded));
    expect(localStorage.getItem('ape.admin.rail')).toBe(saved);
  });

  it.each([390, 1440])('does not flip when resized from %s', async (width) => {
    const resize = viewport(width);
    start();
    const toggle = await screen.findByRole('button', { name: /(?:Expand|Collapse) the menu/ });
    const expanded = toggle.getAttribute('aria-expanded');
    resize(width === 390 ? 1440 : 390);
    expect(toggle.getAttribute('aria-expanded')).toBe(expanded);
  });

  it('draws the unsaved phone scene collapsed, ignoring browser preferences', () => {
    viewport(390);
    localStorage.setItem('ape.admin.rail', 'open');
    const scene = operatorsV073Scenes.find((entry) => entry.key === 'rail-phone-unsaved');
    if (scene?.view !== 'RailScene') throw new Error('Missing rail phone scene');
    expect(scene.frame).toBe('phone');
    expect(scene.props.collapsed).toBeUndefined();
    renderIn(<RailScene {...scene.props} />);
    expect(
      screen.getByRole('button', { name: /Expand the menu/ }).getAttribute('aria-expanded'),
    ).toBe('false');
  });

  it('follows explicit scene props when the viewer switches between folded and open', () => {
    viewport(390);
    const translator = createI18n({ catalogs: [adminCatalog], locale: 'en' });
    const draw = (collapsed: boolean) => (
      <I18nProvider translator={translator}>
        <RailScene product="Test" sections={[]} current="" collapsed={collapsed} />
      </I18nProvider>
    );
    const { rerender } = render(draw(true));
    rerender(draw(false));
    expect(
      screen.getByRole('button', { name: 'Collapse the menu' }).getAttribute('aria-expanded'),
    ).toBe('true');
    rerender(draw(true));
    expect(
      screen.getByRole('button', { name: 'Expand the menu' }).getAttribute('aria-expanded'),
    ).toBe('false');
  });
});
