import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import en from '../i18n/en.ts';
import es from '../i18n/es.json' with { type: 'json' };
import { HomeView } from './HomeView.tsx';

it('greets the member by name and opens settings and the tasks', () => {
  const onSettings = vi.fn();
  const onTasks = vi.fn();
  const translator = createI18n({ catalogs: [{ en, es }], locale: 'en' });
  render(
    <I18nProvider translator={translator}>
      <HomeView name="Mia" onSettings={onSettings} onTasks={onTasks} />
    </I18nProvider>,
  );
  expect(screen.getByText('Hello, Mia')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  expect(onSettings).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Your tasks' }));
  expect(onTasks).toHaveBeenCalledOnce();
});
