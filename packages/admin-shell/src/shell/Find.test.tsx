// Find's local model, callbacks and key binding. Native pointer/focus behavior runs in Chromium.
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RailSection } from '../components/Rail.tsx';
import { renderIn } from '../test/helpers.tsx';
import { Find } from './Find.tsx';
import { findPages } from './find-pages.ts';

const sections: RailSection[] = [
  {
    key: 'people',
    group: 'Members',
    title: 'People',
    items: [
      { id: 'accounts', label: 'Accounts', icon: 'users' },
      { id: 'profiles', label: 'Profiles', icon: 'user' },
      { id: 'private', label: 'Private', icon: 'lock', disabledReason: 'Owner only' },
    ],
  },
  {
    key: 'sample',
    title: 'Extensión',
    items: [{ id: 'notes', label: 'Notas del proyecto', icon: 'book-open' }],
  },
];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function show(locale = 'en') {
  const onGo = vi.fn();
  const view = renderIn(<Find sections={sections} onGo={onGo} />, locale);
  const opener = screen.getByRole('button', { name: locale === 'en' ? 'Find' : 'Buscar' });
  opener.focus();
  fireEvent.click(opener);
  return { ...view, onGo, opener, field: screen.getByRole('combobox') };
}

describe('the Find model', () => {
  it('uses only enabled rail entries, in rail order, without mutating the model', () => {
    expect(findPages(sections, '', 'en').map((page) => page.id)).toEqual([
      'accounts',
      'profiles',
      'notes',
    ]);
    expect(sections[0]?.items).toHaveLength(3);
    expect(findPages(sections, 'private', 'en')).toEqual([]);
    expect(
      findPages(
        [{ key: 'off', items: [{ id: 'off', label: 'Off', icon: 'lock', disabledReason: '' }] }],
        '',
        'en',
      ),
    ).toEqual([]);
  });

  it.each([
    [' aCcOu ', ['accounts']],
    ['MEMBERS', ['accounts', 'profiles']],
    [' people ', ['accounts', 'profiles']],
    ['PROYECTO', ['notes']],
    ['EXTENSIÓN', ['notes']],
    ['missing', []],
  ])('matches page, group and section substrings: %s', (query, ids) => {
    expect(findPages(sections, query as string, 'es').map((page) => page.id)).toEqual(ids);
  });
});

describe('Find in the shell', () => {
  it.each(['ctrlKey', 'metaKey'])('opens with %s+K and cleans up its shortcut', (modifier) => {
    const remove = vi.spyOn(document, 'removeEventListener');
    const view = renderIn(<Find sections={sections} onGo={() => {}} />);
    const opener = screen.getByRole('button', { name: 'Find' });
    opener.focus();
    fireEvent.keyDown(document, { key: 'K', [modifier]: true });
    const field = screen.getByRole('combobox');
    expect(document.activeElement).toBe(field);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    view.unmount();
    expect(remove).toHaveBeenCalledWith('keydown', expect.any(Function));
  });

  it('ignores unmodified typing, other keys and Alt-modified shortcuts', () => {
    renderIn(<Find sections={sections} onGo={() => {}} />);
    fireEvent.keyDown(document, { key: 'k' });
    fireEvent.keyDown(document, { key: 'j', ctrlKey: true });
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true, altKey: true });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('filters, wraps selection, opens with Enter and restores the opener', () => {
    const { field, onGo, opener } = show();
    fireEvent.change(field, { target: { value: 'PEOPLE' } });
    expect(screen.getAllByRole('option')).toHaveLength(2);
    const active = () => screen.getByRole('option', { selected: true });
    expect(active().textContent).toContain('Accounts');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(active().textContent).toContain('Profiles');
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    expect(active().textContent).toContain('Accounts');
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    expect(active().textContent).toContain('Profiles');
    fireEvent.keyDown(field, { key: 'ArrowLeft' });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onGo).toHaveBeenCalledWith('profiles');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('selects a clicked entry and resets selection when the query changes', () => {
    const { field, onGo } = show();
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.change(field, { target: { value: 'proyecto' } });
    expect(screen.getByRole('option', { selected: true }).textContent).toContain(
      'Notas del proyecto',
    );
    fireEvent.click(screen.getByRole('option'));
    expect(onGo).toHaveBeenCalledWith('notes');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows Spanish copy for no matches and never navigates an empty list', () => {
    const { field, onGo } = show('es');
    expect(screen.getByRole('dialog', { name: 'Buscar una página' })).toBeTruthy();
    fireEvent.change(field, { target: { value: 'not-present' } });
    expect(screen.getByRole('status').textContent).toBe('No hay páginas que coincidan.');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onGo).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('wraps Tab between the close button and field, and closes from its button', () => {
    const { field, opener } = show();
    const close = screen.getByRole('button', { name: 'Close' });
    fireEvent.keyDown(field, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(field);
    expect(fireEvent.keyDown(field, { key: 'Tab', shiftKey: true })).toBe(true);
    fireEvent.click(close);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('dismisses on the backdrop, not on an interior pointer press', () => {
    const { field, opener } = show();
    fireEvent.pointerDown(field);
    expect(screen.getByRole('dialog')).toBeTruthy();
    const scrim = screen.getByRole('dialog').parentElement;
    if (!scrim) throw new Error('Missing backdrop');
    expect(fireEvent.pointerDown(scrim)).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('uses the phone width for its sheet', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }));
    show();
    expect(screen.getByRole('dialog').style.width).toBe('100%');
  });

  it('keeps a native-dialog opener alive and renders Find in that top layer', () => {
    renderIn(
      <dialog open aria-label="Console">
        <button type="button">Rail page</button>
      </dialog>,
    );
    const host = screen.getByRole('dialog', { name: 'Console' });
    const opener = within(host).getByRole('button');
    renderIn(<Find sections={sections} onGo={() => {}} />);
    opener.focus();
    fireEvent.keyDown(opener, { key: 'k', ctrlKey: true });
    const field = within(host).getByRole('combobox');
    expect(document.activeElement).toBe(field);
    expect(fireEvent.keyDown(field, { key: 'Escape' })).toBe(false);
    expect(screen.queryByRole('dialog', { name: 'Find a page' })).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});
