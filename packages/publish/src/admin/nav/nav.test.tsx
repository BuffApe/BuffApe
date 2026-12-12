// @vitest-environment jsdom
// The navigation editor as a person uses it: P1's look (top bar and footer, a link renamed in
// place, the language picker, "Changes not live" and "Publish menus"), a language that shows the
// default language's menu read only, reordering, nesting one level, removing, adding a link to a
// page or an address (an unsafe one refused), and the links' own editing rules.
import { adminCatalog } from '@buffcore/admin-shell/catalogs';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '../i18n/en.ts';
import es from '../i18n/es.json' with { type: 'json' };
import { LinkSheet } from './LinkSheet.tsx';
import * as l from './links.ts';
import { NavView, type NavViewProps } from './NavView.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
});

function mount(ui: ReactNode, locale = 'en') {
  const translator = createI18n({ catalogs: [adminCatalog, { en, es }], locale });
  const el = document.createElement('div');
  document.body.append(el);
  root = createRoot(el);
  act(() => root?.render(<I18nProvider translator={translator}>{ui}</I18nProvider>));
  return el;
}
const button = (el: Element, name: string) =>
  [...el.querySelectorAll('button')].find(
    (b) => b.textContent?.includes(name) || b.getAttribute('aria-label') === name,
  ) as HTMLButtonElement;
const click = (target: Element) =>
  act(() => void target.dispatchEvent(new MouseEvent('click', { bubbles: true })));
function type(input: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = Object.getPrototypeOf(input);
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(input, value);
    input.dispatchEvent(
      new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  });
}
const field = <E extends Element>(el: Element, label: string) => {
  const found = [...el.querySelectorAll('label')].find((x) => x.textContent?.trim() === label);
  return el.querySelector(`#${CSS.escape(found?.htmlFor ?? 'none')}`) as E;
};

const ID = '01900000-0000-7000-8000-0000000000a1';
const menu = () =>
  l.fromMenu({
    links: [
      { label: 'Docs', itemId: ID },
      { label: 'Blog', href: '/blog' },
      { label: 'Team', href: '/team' },
    ],
  });
const target = (link: l.EditLink) => link.href ?? (link.itemId ? '/docs/start' : '');

function view(props: Partial<NavViewProps> = {}) {
  const onChange = vi.fn();
  const el = mount(
    <NavView
      languages={['en', 'es']}
      language="en"
      top={menu()}
      footer={l.fromMenu({ links: [{ label: 'Status', href: 'https://status.example.com' }] })}
      target={target}
      onChange={onChange}
      onAdd={vi.fn()}
      onPublish={vi.fn()}
      {...props}
    />,
    props.language ?? 'en',
  );
  return { el, onChange };
}

describe('the navigation editor', () => {
  it('draws both menus with where each link leads, and publishes only changes', () => {
    const onPublish = vi.fn();
    const { el } = view({ onPublish });
    const text = el.textContent ?? '';
    for (const words of [
      'Top bar',
      'Footer',
      'Docs',
      '/docs/start',
      '/blog',
      'Team',
      'https://status.example.com',
    ])
      expect(text).toContain(words);
    expect(text).not.toContain('Changes not live');
    expect(button(el, 'Publish menus').disabled).toBe(true);
    act(() => root?.unmount());
    const dirty = view({ dirty: true, onPublish }).el;
    expect(dirty.textContent).toContain('Changes not live');
    click(button(dirty, 'Publish menus'));
    expect(onPublish).toHaveBeenCalled();
  });

  it('moves, renames and removes links', () => {
    const { el, onChange } = view();
    const labels = () => onChange.mock.lastCall?.[1].map((x: l.EditLink) => x.label);
    expect(button(el, 'Move Docs up').disabled).toBe(true);
    expect(button(el, 'Move Team down').disabled).toBe(true);
    click(button(el, 'Move Docs down'));
    expect(labels()).toEqual(['Blog', 'Docs', 'Team']);
    expect(onChange.mock.lastCall?.[0]).toBe('top');
    click(button(el, 'Move Blog up'));
    expect(labels()).toEqual(['Blog', 'Docs', 'Team']);

    click(button(el, 'Rename Blog'));
    expect(field<HTMLInputElement>(el, 'Name').maxLength).toBe(80);
    type(field(el, 'Name'), 'Journal');
    click(button(el, 'Save'));
    expect(labels()).toEqual(['Docs', 'Journal', 'Team']);

    click(button(el, 'Rename Docs'));
    click(button(el, 'Remove'));
    expect(labels()).toEqual(['Blog', 'Team']);

    click(button(el, 'Rename Docs'));
    click(button(el, 'Cancel'));
    expect(field(el, 'Name')).toBeNull();
  });

  it('opens with a link being renamed, as P1 draws it', () => {
    const top = menu();
    const { el } = view({ top, renaming: top[1]?.id as string });
    expect(field<HTMLInputElement>(el, 'Name').value).toBe('Blog');
  });

  it('shows the default language’s menu read only until a language has its own', () => {
    const onMake = vi.fn();
    const onLanguage = vi.fn();
    const { el } = view({ language: 'es', fallback: 'en', onMake, onLanguage });
    expect(el.textContent).toContain('Español usa el menú en inglés');
    expect(button(el, 'Publicar los menús')).toBeUndefined();
    expect(button(el, 'Añadir enlace')).toBeUndefined();
    expect(button(el, 'Subir Docs')).toBeUndefined();
    click(button(el, 'Crear un menú para Español'));
    expect(onMake).toHaveBeenCalled();
    type(el.querySelector('select') as HTMLSelectElement, 'en');
    expect(onLanguage).toHaveBeenCalledWith('en');
  });

  it('says a menu is empty, and adds to the menu asked', () => {
    const onAdd = vi.fn();
    const { el } = view({ top: [], onAdd, state: <p>Refused.</p> });
    expect(el.textContent).toContain('No links yet.');
    expect(el.textContent).toContain('Refused.');
    click(button(el, 'Add link'));
    expect(onAdd).toHaveBeenCalledWith('top');
  });
});

describe('adding a link', () => {
  const pages = [{ itemId: ID, title: 'Start', path: '/docs/start' }];

  it('adds a link to a page', () => {
    const onAdd = vi.fn();
    const el = mount(<LinkSheet pages={pages} onAdd={onAdd} onClose={vi.fn()} />);
    expect(button(el, 'Add link').disabled).toBe(true);
    type(field(el, 'Name'), ' Guides ');
    click(button(el, 'Add link'));
    expect(onAdd).toHaveBeenCalledWith({ label: 'Guides', itemId: ID });
  });

  it('adds an address, refusing an unsafe one', () => {
    const onAdd = vi.fn();
    const onClose = vi.fn();
    const el = mount(<LinkSheet pages={[]} onAdd={onAdd} onClose={onClose} />);
    type(field(el, 'Name'), 'Status');
    type(field(el, 'Path or address'), 'javascript:alert(1)');
    expect(el.textContent).toContain('Type a path that starts with /');
    expect(button(el, 'Add link').disabled).toBe(true);
    type(field(el, 'Path or address'), 'https://status.example.com');
    click(button(el, 'Add link'));
    expect(onAdd).toHaveBeenCalledWith({ label: 'Status', href: 'https://status.example.com' });
    type(field(el, 'Links to'), 'page');
    expect(el.textContent).toContain('No pages in this language yet.');
    click(button(el, 'Cancel'));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('the links', () => {
  it('round-trips a menu, keeping its banner', () => {
    const banner = { text: 'Hi' };
    const saved = {
      links: [
        { label: 'A', itemId: ID },
        { label: 'C', href: '/c' },
      ],
      banner,
    };
    expect(l.toMenu(l.fromMenu(saved), saved)).toEqual(saved);
    expect(l.toMenu(l.fromMenu(undefined))).toEqual({ links: [] });
  });

  it('keeps the list as it is when a move can’t apply', () => {
    const links = menu();
    const [docs, , team] = links as [l.EditLink, l.EditLink, l.EditLink];
    expect(l.move(links, docs.id, -1)).toBe(links);
    expect(l.move(links, team.id, 1)).toBe(links);
    expect(l.move(links, 'nowhere', 1)).toBe(links);
    expect(l.add(links, { label: 'New', href: '/new' })).toHaveLength(4);
  });
});
