import { EmptyState } from '@buffcore/admin-shell';
import { adminCatalog } from '@buffcore/admin-shell/catalogs';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { expect, it, vi } from 'vitest';
import en from './i18n/en.ts';
import es from './i18n/es.json' with { type: 'json' };
import { TasksView } from './TasksScreen.tsx';

// The console's views render alone, props in and UI out: test each one's states like this.
const inConsole = (ui: ReactElement, locale = 'en') =>
  render(
    <I18nProvider
      translator={createI18n({ catalogs: [adminCatalog, { en, es }], locale, pseudo: true })}
    >
      {ui}
    </I18nProvider>,
  );

it("renders the console's components", () => {
  render(<EmptyState title="Nothing here yet" />);
  expect(screen.getByText('Nothing here yet')).toBeTruthy();
});

const task = {
  id: '01928c6e-0000-7000-8000-0000000000a1',
  title: 'Call the plumber',
  createdAt: '2026-10-18T09:00:00.000Z',
};

it('lists every account’s tasks and shows more on request', () => {
  const onMore = vi.fn();
  inConsole(<TasksView tasks={[task]} hasMore onMore={onMore} />);
  expect(screen.getByText('Call the plumber')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
  expect(onMore).toHaveBeenCalledOnce();
});

it('says so when there are none, in Spanish too', () => {
  inConsole(<TasksView tasks={[]} />, 'es');
  expect(screen.getByText('Todavía no hay tareas.')).toBeTruthy();
});

it('shows the loading or error state instead of the list', () => {
  inConsole(<TasksView tasks={[task]} state={<p>Loading</p>} />);
  expect(screen.getByText('Loading')).toBeTruthy();
  expect(screen.queryByText('Call the plumber')).toBeNull();
});

it('takes every word from the catalogs: en-XA leaves no plain English', () => {
  const { container } = inConsole(<TasksView tasks={[]} hasMore onMore={vi.fn()} />, 'en-XA');
  expect(container.textContent).not.toMatch(/[A-Za-z]{2,}/);
});
