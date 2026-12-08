import { SCENE_LOOK_ATTR, SCENE_LOOK_CHANGE } from '@buffcore/contracts/prototype';
import { type Catalog, checkCatalogs } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import { extendTheme, themes } from '@buffcore/tokens';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { createPrototype, type PrototypeScenes, prototypeCatalog } from './index.ts';

const scenes: PrototypeScenes = {
  scenes: [
    {
      key: 'home',
      title: 'Home · empty',
      surface: 'app',
      frame: 'phone',
      view: 'Home',
      props: {},
    },
    {
      key: 'home-tablet',
      title: 'Home · tablet',
      surface: 'app',
      frame: 'tablet',
      view: 'Home',
      props: {},
    },
    {
      key: 'home-big',
      title: 'Home · scale 1.3',
      surface: 'app',
      frame: 'phone',
      scale: 1.3,
      view: 'Home',
      props: {},
    },
    {
      key: 'people',
      title: 'People',
      surface: 'admin',
      frame: 'admin',
      view: 'People',
      props: { count: 3 },
    },
  ],
  flows: [
    {
      key: 'start',
      title: 'Getting started',
      steps: [
        { scene: 'home', caption: 'Nothing yet' },
        { scene: 'people', caption: 'Someone joined' },
      ],
    },
  ],
};

function People({ count }: { count: number }) {
  const t = useT();
  return <p>{t('test.people', { count })}</p>;
}
const catalogs = [
  { en: { 'test.people': '{count} people' }, es: { 'test.people': '{count} personas' } },
];

const warm = extendTheme(themes.neutral, {
  key: 'brand',
  label: 'Brand',
  modes: { 'warm-reading': 'light' },
});

function open(
  path: string,
  options: { appUrl?: string; catalogs?: Catalog[]; home?: boolean; locales?: string[] } = {
    appUrl: 'http://app.test',
    home: true,
  },
) {
  window.history.replaceState(null, '', path);
  const { locales = ['en', 'es'], ...rest } = options;
  const Prototype = createPrototype({
    product: { name: 'demo', locales },
    scenes,
    views: { People },
    theme: warm,
    ...rest,
    catalogs: [...catalogs, ...(options.catalogs ?? [])],
  });
  return render(<Prototype />);
}

const frame = () => document.querySelector('iframe') as HTMLIFrameElement;
const query = () => Object.fromEntries(new URL(frame().src, 'http://admin.test').searchParams);

it('remounts a console look on a URL change and marks the committed query', () => {
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  onTestFinished(() => scroll.mockRestore());
  const start = '?key=people&locale=en&mode=light';
  open(`/_scene${start}`);
  const html = document.documentElement;
  const initial = screen.getByText('3 people');
  expect(html.getAttribute(SCENE_LOOK_ATTR)).toBe(start);
  const show = (query: string) =>
    act(() => {
      history.replaceState(history.state, '', query);
      window.dispatchEvent(new Event(SCENE_LOOK_CHANGE));
    });
  show('?key=people&locale=ar-XB&mode=contrast');
  expect(initial.isConnected).toBe(false);
  expect(html.getAttribute(SCENE_LOOK_ATTR)).toBe(location.search);
  expect(html.lang).toBe('ar-XB');
  expect(html.dir).toBe('rtl');
  expect(html.dataset.mode).toBe('contrast');
  expect(scroll).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
  show('?key=missing&locale=en&mode=light');
  expect(html.hasAttribute(SCENE_LOOK_ATTR)).toBe(false);
});

it("shows BuffCore's own strings in a Spanish scene", () => {
  function Missing() {
    const t = useT();
    return <p>{t('core.errors.notFound')}</p>;
  }
  window.history.replaceState(null, '', '/_scene?key=people&locale=es&mode=light');
  const Prototype = createPrototype({
    product: { name: 'demo', locales: ['en', 'es'] },
    scenes,
    views: { People: Missing },
    theme: warm,
  });
  render(<Prototype />);
  expect(screen.getByText('No lo encontramos.')).toBeTruthy();
});

it('keeps the view mounted when the router changes the look of the same scene', () => {
  window.history.replaceState(null, '', '/_scene?key=people&locale=en&mode=light');
  const Prototype = createPrototype({
    product: { name: 'demo', locales: ['en'] },
    scenes,
    views: { People },
    theme: warm,
    catalogs,
  });
  const view = render(<Prototype />);
  const initial = screen.getByText('3 people');
  const next = '?key=people&locale=en&mode=contrast';
  history.replaceState(history.state, '', `/_scene${next}`);
  view.rerender(<Prototype />);
  // A remount of the whole look here made each router step about 80 ms slower.
  expect(screen.getByText('3 people')).toBe(initial);
  expect(document.documentElement.dataset.mode).toBe('contrast');
  expect(document.documentElement.getAttribute(SCENE_LOOK_ATTR)).toBe(next);
});

describe('the prototype viewer', () => {
  it('lists the app, the app and admin scenes and the flows, and shows a chosen scene in its frame', () => {
    open('/prototype?scene=home');
    const nav = screen.getByRole('navigation', { name: 'Scenes and flows' });
    for (const title of [
      'Working app',
      'Home · empty',
      'Home · tablet',
      'People',
      'Getting started',
    ])
      expect(within(nav).getByRole('button', { name: title })).toBeTruthy();
    expect(frame().src.startsWith('http://app.test/_scene?')).toBe(true);
    expect(frame().dataset.frame).toBe('phone');
    expect(query()).toEqual({ key: 'home', theme: 'brand', mode: 'light', locale: 'en' });
  });

  it('shows no language switch while the product offers one language', () => {
    open('/prototype?scene=home', { appUrl: 'http://app.test', home: true, locales: ['en'] });
    expect(screen.getByLabelText('Theme')).toBeTruthy();
    expect(screen.queryByLabelText('Language')).toBeNull();
  });

  it('switches theme, mode and language for the scene, and keeps them in the URL', () => {
    open('/prototype?scene=home');
    const theme = screen.getByLabelText('Theme') as HTMLSelectElement;
    expect([...theme.options].map((o) => o.value)).toEqual(['neutral', 'soft', 'brand']);
    const mode = screen.getByLabelText('Mode') as HTMLSelectElement;
    expect([...mode.options].map((o) => o.value)).toEqual([
      'light',
      'dark',
      'contrast',
      'warm-reading',
    ]);
    const language = screen.getByLabelText('Language') as HTMLSelectElement;
    expect([...language.options].map((o) => o.value)).toEqual(['en', 'es', 'en-XA', 'ar-XB']);

    fireEvent.change(mode, { target: { value: 'warm-reading' } });
    fireEvent.change(language, { target: { value: 'ar-XB' } });
    expect(query()).toMatchObject({ theme: 'brand', mode: 'warm-reading', locale: 'ar-XB' });
    // Soft has no warm reading: the scene falls back to light.
    fireEvent.change(theme, { target: { value: 'soft' } });
    expect(query()).toMatchObject({ theme: 'soft', mode: 'light' });
    expect(window.location.search).toContain('theme=soft');
  });

  it('opens on the working app, with every scene one rail item away', () => {
    open('/prototype');
    const nav = screen.getByRole('navigation', { name: 'Scenes and flows' });
    expect(
      within(nav).getByRole('button', { name: 'Working app' }).getAttribute('aria-current'),
    ).toBe('page');
    expect(screen.getByRole('heading', { name: 'The app' })).toBeTruthy();
    // The home alone: no device frame around it, one frame only.
    expect(frame().src).toBe('http://app.test/prototype?embed=1&mode=light&locale=en&scale=1');
    expect(frame().dataset.frame).toBeUndefined();
    expect(screen.getByRole('link', { name: 'Open in a new tab' }).getAttribute('href')).toBe(
      'http://app.test/prototype',
    );
    expect(
      screen.getByText(
        'The app keeps the product’s theme. The scenes are still here, in the rail: pick one to see it in its frame.',
      ),
    ).toBeTruthy();

    fireEvent.click(within(nav).getByRole('button', { name: 'Home · empty' }));
    expect(frame().dataset.frame).toBe('phone');
    expect(query()).toEqual({ key: 'home', theme: 'brand', mode: 'light', locale: 'en' });

    fireEvent.click(within(nav).getByRole('button', { name: 'Working app' }));
    expect(frame().src).toBe('http://app.test/prototype?embed=1&mode=light&locale=en&scale=1');
  });

  it('passes the display, language and scale to the embedded app, and keeps its theme', () => {
    open('/prototype');
    const before = frame().src;
    fireEvent.change(screen.getByLabelText('Theme'), { target: { value: 'soft' } });
    // The theme switch is for scenes: the app keeps the product's own theme.
    expect(frame().src).toBe(before);
    fireEvent.change(screen.getByLabelText('Mode'), { target: { value: 'dark' } });
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'es' } });
    fireEvent.change(screen.getByLabelText('Text scale'), { target: { value: '1.3' } });
    expect(query()).toEqual({
      embed: '1',
      mode: 'dark',
      locale: 'es',
      scale: '1.3',
    });
  });

  it('starts on the first scene in a static export, which has no app to embed', () => {
    open('/prototype', { appUrl: '' });
    expect(screen.queryByRole('button', { name: 'Working app' })).toBeNull();
    expect(frame().getAttribute('src')).toMatch(/^\/_scene\?key=home&/);
  });

  it('starts on the first scene for a product made before the prototype home', () => {
    open('/prototype', { appUrl: 'http://app.test', home: false });
    expect(screen.queryByRole('button', { name: 'Working app' })).toBeNull();
    expect(frame().dataset.frame).toBe('phone');
  });

  it('opens the gallery when the workbench asks for the scenes', () => {
    open('/prototype?scenes=1');
    expect(frame().dataset.frame).toBe('phone');
    expect(query().key).toBe('home');
  });

  it('names each mode in words, the product’s own name first', () => {
    const names = (mode: HTMLSelectElement) => [...mode.options].map((o) => o.text);
    open('/prototype');
    // The console names light, dark and contrast; a mode no catalog names is its key in words.
    expect(names(screen.getByLabelText('Mode') as HTMLSelectElement)).toEqual([
      'Light',
      'Dark',
      'High contrast',
      'Warm reading',
    ]);
    cleanup();

    open('/prototype', {
      appUrl: 'http://app.test',
      home: true,
      catalogs: [
        { en: { 'admin.prototype.mode.warm-reading': 'Warm, for reading at night' } },
        { en: { 'shell.settings.mode.contrast': 'Strong contrast' } },
      ],
    });
    expect(names(screen.getByLabelText('Mode') as HTMLSelectElement)).toEqual([
      'Light',
      'Dark',
      'High contrast', // the console's name comes before the app's
      'Warm, for reading at night',
    ]);
  });

  it('shows each app scene at its own scale until one is picked, which then wins', () => {
    open('/prototype?scene=home-big');
    const scale = screen.getByLabelText('Text scale') as HTMLSelectElement;
    expect([...scale.options].map((o) => o.text)).toEqual(['Text 100%', 'Text 115%', 'Text 130%']);
    // The scene's own scale, which its page applies by itself.
    expect(scale.value).toBe('1.3');
    expect(query().scale).toBeUndefined();

    fireEvent.change(scale, { target: { value: '1.15' } });
    expect(query()).toMatchObject({ key: 'home-big', scale: '1.15' });
    expect(window.location.search).toContain('scale=1.15');
    fireEvent.click(screen.getByRole('button', { name: 'Home · empty' }));
    expect(query()).toMatchObject({ key: 'home', scale: '1.15' });

    // Admin scenes stay at 1.
    fireEvent.click(screen.getByRole('button', { name: 'People' }));
    expect(query().scale).toBeUndefined();
    expect(scale.value).toBe('1');
    expect(scale.disabled).toBe(true);
  });

  it('lists a scale the menu lacks when a link asks for it', () => {
    open('/prototype?scene=home&scale=1.2');
    const scale = screen.getByLabelText('Text scale') as HTMLSelectElement;
    expect(scale.value).toBe('1.2');
    expect(scale.selectedOptions[0]?.text).toBe('Text 120%');
    expect(query().scale).toBe('1.2');
  });

  it('shows admin scenes from its own server in the admin frame', () => {
    open('/prototype?scene=people&mode=dark');
    // Beside the viewer: /_scene on the development server.
    expect(frame().getAttribute('src')).toBe('./_scene?key=people&theme=brand&mode=dark&locale=en');
    expect(new URL(frame().src).pathname).toBe('/_scene');
    expect(frame().dataset.frame).toBe('admin');
    expect(screen.getByRole('link', { name: 'Open alone' }).getAttribute('href')).toBe(
      frame().getAttribute('src'),
    );
  });

  it('works under /prototype/ in a static export, with the app scenes at the site’s root', () => {
    open('/prototype/?scene=people', { appUrl: '' });
    expect(new URL(frame().src).pathname).toBe('/prototype/_scene');
    fireEvent.click(screen.getByRole('button', { name: 'Home · empty' }));
    expect(frame().getAttribute('src')).toMatch(/^\/_scene\?key=home&/);
  });

  it('steps through a flow with its captions', () => {
    open('/prototype');
    fireEvent.click(screen.getByRole('button', { name: 'Getting started' }));
    expect(screen.getByText('Step 1 of 2: Nothing yet')).toBeTruthy();
    expect(query().key).toBe('home');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Step 2 of 2: Someone joined')).toBeTruthy();
    expect(query().key).toBe('people');
    expect(screen.getByRole('button', { name: 'Next' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(query().key).toBe('home');
  });

  it('says how to show app scenes when it has no app address', () => {
    open('/prototype', {});
    expect(screen.getByText(/pass appUrl to createPrototype/)).toBeTruthy();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('refuses an admin scene whose view it was not given', () => {
    expect(() =>
      createPrototype({ product: { name: 'demo', locales: ['en'] }, scenes, views: {} }),
    ).toThrow(/"people" \(People\)/);
  });

  it('has every string in Spanish', () => {
    expect(checkCatalogs(prototypeCatalog.en ?? {}, { es: prototypeCatalog.es ?? {} })).toEqual([]);
  });
});

describe('an admin scene page', () => {
  it('shows only the view, with its props, in the asked theme, mode and language', () => {
    const { container } = open('/_scene?key=people&theme=soft&mode=dark&locale=es');
    expect(screen.getByText('3 personas')).toBeTruthy();
    expect(document.documentElement.getAttribute('data-mode')).toBe('dark');
    expect(document.documentElement.lang).toBe('es');
    expect(container.querySelector('style')?.textContent).toContain('"Nunito"');
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('shows under /prototype/_scene/ in a static export, as a file server answers it', () => {
    open('/prototype/_scene/?key=people&locale=es');
    expect(screen.getByText('3 personas')).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('mirrors right to left in ar-XB', () => {
    open('/_scene?key=people&locale=ar-XB');
    expect(document.documentElement.dir).toBe('rtl');
  });

  it('says when there is no such scene', () => {
    open('/_scene?key=nope');
    expect(screen.getByText('There is no admin scene called “nope”.')).toBeTruthy();
  });
});
