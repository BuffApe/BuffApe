import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { studioActions } from '../../app/actions.ts';
import { StudioPages } from '../../app/pages.tsx';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import type { StudioPage } from '../types.ts';
import { scaleFacts } from './work-test-data.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function draw(narrow = false, state = scaleFacts()) {
  if (narrow)
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  const actions = studioActions(vi.fn(async () => ({ ok: true })));
  function Pages() {
    const [page, go] = useState<StudioPage>('work');
    actions.go = go;
    return (
      <>
        {page === 'prototype' && (
          <button type="button" onClick={() => go('work')}>
            Back to Work
          </button>
        )}
        <StudioPages {...{ state, page, actions }} />
      </>
    );
  }
  return render(
    <LoopLocale>
      <Pages />
    </LoopLocale>,
  );
}

const scroller = () => document.querySelector('[data-work-scroll]') as HTMLElement;

it('keeps the scroll position of the Work page when a change is opened and closed', () => {
  draw();
  scroller().scrollTop = 120;
  fireEvent.scroll(scroller());
  fireEvent.click(screen.getByRole('button', { name: 'Choose C-018 Choose a saving message' }));
  fireEvent.click(screen.getByRole('button', { name: 'Back to Work' }));
  expect(scroller().scrollTop).toBe(120);
});

it('clears the search and filters from the empty result and returns focus to the search', () => {
  draw();
  const search = screen.getByRole('searchbox', { name: 'Search changes' });
  fireEvent.change(search, { target: { value: 'no such change' } });
  expect(screen.getByText('No changes match your search or filters.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));
  expect(screen.queryByText('No changes match your search or filters.')).toBeNull();
  expect(document.activeElement).toBe(search);
});

it('opens the filters sheet on a phone and closes it again', () => {
  draw(true);
  fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
  expect(screen.getByRole('dialog', { name: 'Filters' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog', { name: 'Filters' })).toBeNull();
});

it('shows the prototype step on a phone when a change has no unfinished dependencies', () => {
  const state = scaleFacts();
  const change = state.plan?.changes.find(({ id }) => id === 'C-019');
  if (!change) throw new Error('fixture');
  delete change.noScreens;
  draw(true, state);
  const row = screen.getByRole('button', { name: 'Choose C-019 Clear the search' });
  expect(row.querySelector('[data-work-next]')?.textContent).toBe('Open the prototype');
});

it('fits a blocked row to the phone column with an ellipsis and keeps the full label', () => {
  const measure = (text: string) => text.length * 10;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ({ font: '', measureText: (text: string) => ({ width: measure(text) }) }) as never,
  );
  let fit: () => void = () => undefined;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        fit = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 200,
  } as DOMRect);
  draw(true);
  const retry = screen.getByRole('button', { name: /^Choose C-020 .*Waits for/ });
  const line = retry.querySelector('[data-work-next]') as HTMLElement;
  expect(line.textContent?.endsWith('…')).toBe(true);
  expect(line.textContent?.length).toBeLessThanOrEqual(20);
  expect(retry.getAttribute('aria-label')).toContain('Waits for “Save a draft offline” +2 more');
  act(() => fit());
  expect(line.textContent?.endsWith('…')).toBe(true);
});
