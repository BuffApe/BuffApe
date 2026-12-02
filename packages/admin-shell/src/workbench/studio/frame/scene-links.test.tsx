import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { addressedScene, addressPath, sceneHref } from '../../app/scene-address.ts';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { usePrototypeUi } from '../../app/usePrototypeUi.ts';
import { PanelEnd } from './PanelNotice.tsx';

afterEach(() => window.history.replaceState(null, '', '#/brief'));

it.each([
  ['en', 'Open Notes list in the preview', 'Open empty in the preview'],
  ['es', 'Abrir Notes list en la vista previa', 'Abrir empty en la vista previa'],
])('ends a turn that changed scenes with plain links to them (%s)', (locale, list, empty) => {
  render(
    <LoopLocale locale={locale}>
      <ul>
        <PanelEnd
          agent="Claude Code"
          end={{
            seconds: 12,
            scenes: [
              { key: 'notes/list', title: 'Notes list' },
              { key: 'empty', title: '' },
            ],
          }}
        />
      </ul>
    </LoopLocale>,
  );
  expect(screen.getByRole('link', { name: list }).getAttribute('href')).toBe(
    '#/prototype?scene=notes%2Flist',
  );
  expect(screen.getByRole('link', { name: empty }).getAttribute('href')).toBe(
    '#/prototype?scene=empty',
  );
});

it('shows no links for a turn without scenes', () => {
  render(
    <LoopLocale>
      <ul>
        <PanelEnd agent="Claude Code" end={{ seconds: 3 }} />
      </ul>
    </LoopLocale>,
  );
  expect(screen.queryByRole('link')).toBeNull();
});

it('reads a scene address and keeps its page', () => {
  expect(addressedScene(sceneHref('notes/list'))).toBe('notes/list');
  expect(addressedScene('#/prototype')).toBeUndefined();
  expect(addressedScene('#/brief?scene=x')).toBeUndefined();
  expect(addressPath(sceneHref('x'))).toBe('#/prototype');
  expect(addressPath('#/brief')).toBe('#/brief');
});

it('opens the linked scene in the preview once, then the address is the page again', () => {
  window.history.replaceState(null, '', sceneHref('notes-empty'));
  const hook = renderHook(() => usePrototypeUi([]));
  expect(hook.result.current.ui.screen).toBe('notes-empty');
  expect(window.location.hash).toBe('#/prototype');
  // A link clicked while the preview is open moves it to that scene.
  act(() => {
    window.history.replaceState(null, '', sceneHref('notes-list'));
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  expect(hook.result.current.ui.screen).toBe('notes-list');
  expect(window.location.hash).toBe('#/prototype');
});
