import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { studioActions } from '../../app/actions.ts';
import { StudioPages } from '../../app/pages.tsx';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import { Card } from './SwimlaneCard.tsx';

it('selects the card once through the existing change handler, and keeps Merge separate', () => {
  const onChange = vi.fn();
  const post = vi.fn(async () => ({ ok: true }));
  const state = JSON.parse(JSON.stringify(loopFacts()).replaceAll('C-001', 'C-006'));
  render(
    <LoopLocale>
      <StudioPages page="work" state={state} actions={studioActions(post)} onChange={onChange} />
    </LoopLocale>,
  );
  const card = screen.getByRole('article', { name: 'C-006 Notes' });
  expect(card.hasAttribute('tabindex')).toBe(false);
  fireEvent.click(screen.getByText('Notes', { selector: '[translate="no"]' }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith('C-006');
  onChange.mockClear();
  fireEvent.click(within(card).getByRole('button', { name: 'Merge' }));
  expect(post).toHaveBeenCalledExactlyOnceWith('/api/merge', { change: 'C-006' });
  expect(onChange).not.toHaveBeenCalled();
});

it.each([
  ['en', 'Choose C-006 Notes'],
  ['es', 'Elegir C-006 Notes'],
])('names the existing select button (%s)', (locale, name) => {
  const onChange = vi.fn();
  const state = JSON.parse(JSON.stringify(loopFacts()).replaceAll('C-001', 'C-006'));
  render(
    <LoopLocale locale={locale}>
      <StudioPages page="work" state={state} actions={studioActions(vi.fn())} onChange={onChange} />
    </LoopLocale>,
  );
  fireEvent.click(screen.getByRole('button', { name }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith('C-006');
});

it('selects empty card space and leaves nested actions, links and inputs alone', () => {
  const onSelect = vi.fn();
  const onAction = vi.fn();
  const drawn = render(
    <LoopLocale>
      <Card
        c={{
          id: 'C-006',
          name: 'Notes',
          lane: 'work',
          col: 'planned',
          unplanned: true,
          upgrade: true,
        }}
        onSelect={onSelect}
        onAction={onAction}
      />
    </LoopLocale>,
  );
  const card = screen.getByRole('article');
  fireEvent.click(card);
  expect(onSelect).toHaveBeenCalledExactlyOnceWith('C-006');
  onSelect.mockClear();
  for (const button of screen.getAllByRole('button'))
    fireEvent.click(button.querySelector('svg') ?? button);
  expect(onAction.mock.calls).toEqual([['card.addToPlan'], ['card.openChange']]);
  for (const tag of ['a', 'input', 'select', 'textarea']) {
    const input = document.createElement(tag);
    card.append(input);
    fireEvent.click(input);
  }
  expect(onSelect).not.toHaveBeenCalled();
  drawn.rerender(
    <LoopLocale>
      <Card c={{ id: 'C-006', name: 'Notes', lane: 'work', col: 'planned' }} />
    </LoopLocale>,
  );
  expect(() => fireEvent.click(screen.getByRole('article'))).not.toThrow();
});
