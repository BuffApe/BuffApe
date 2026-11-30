import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StudioLook } from '../../../components/look.ts';
import { adminCatalog } from '../../../i18n/index.ts';
import { studioCatalog } from '../i18n/index.ts';
import { Board } from './Swimlanes.tsx';
import type { Card } from './types.ts';

const cards: Card[] = [
  { id: 'C-3', name: 'Shipped', lane: 'm1', col: 'done' },
  { id: 'C-2', name: 'Checking', lane: 'm1', col: 'checks' },
  { id: 'C-1', name: 'Next', lane: 'm1', col: 'planned' },
  { id: 'C-4', name: 'Also shipped', lane: 'm1', col: 'done' },
];

function draw(narrow: boolean) {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
  return render(
    <I18nProvider translator={translator}>
      <StudioLook value={{ narrow }}>
        <Board lanes={[{ id: 'm1', label: 'M1' }]} cards={cards} />
      </StudioLook>
    </I18nProvider>,
  );
}

describe.each([false, true])('the board, narrow %s', (narrow) => {
  it('heads every stage with its count', () => {
    const view = draw(narrow);
    const heads = view.container.querySelector('[aria-hidden="true"]');
    expect([...(heads?.children ?? [])].map((head) => head.textContent)).toEqual([
      'Planned1',
      'Prototype0',
      'Building0',
      'Checks1',
      'Done2',
    ]);
  });
});

it('lists a lane’s cards in one column on a phone, in stage order', () => {
  const columns = (lane: HTMLElement) => lane.querySelector('[style*="grid-template-columns"]');
  const wide = draw(false);
  expect(columns(screen.getByRole('region', { name: 'M1' }))).not.toBeNull();
  wide.unmount();
  draw(true);
  const lane = screen.getByRole('region', { name: 'M1' });
  expect(columns(lane)).toBeNull();
  const ids = within(lane)
    .getAllByText(/^C-\d$/)
    .map((id) => id.textContent);
  expect(ids).toEqual(['C-1', 'C-2', 'C-3', 'C-4']);
});
