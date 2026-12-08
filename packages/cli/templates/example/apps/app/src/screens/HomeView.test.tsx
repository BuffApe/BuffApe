import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { messages } from '../i18n/catalogs.gen.ts';
import { HomeView } from './HomeView.tsx';

it('greets the member by name and opens settings and the tasks', () => {
  const onSettings = vi.fn();
  const onTasks = vi.fn();
  const translator = createI18n({ catalogs: [messages], locale: 'en' });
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
