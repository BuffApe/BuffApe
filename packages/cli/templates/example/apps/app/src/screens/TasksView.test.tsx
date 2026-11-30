import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import en from '../i18n/en.ts';
import es from '../i18n/es.json' with { type: 'json' };
import { TasksView, type TasksViewProps } from './TasksView.tsx';

function show(props: Partial<TasksViewProps> = {}, locale = 'en') {
  const all: TasksViewProps = {
    tasks: [],
    loading: false,
    draft: '',
    onDraft: vi.fn(),
    onAdd: vi.fn(),
    adding: false,
    onBack: vi.fn(),
    ...props,
  };
  render(
    <I18nProvider translator={createI18n({ catalogs: [{ en, es }], locale, pseudo: true })}>
      <TasksView {...all} />
    </I18nProvider>,
  );
  return all;
}

it('lists the tasks and adds the one typed', () => {
  const task = { id: 't1', title: 'Call the plumber', createdAt: '2026-10-18T09:00:00.000Z' };
  const props = show({ tasks: [task], draft: 'Buy milk' });
  expect(screen.getByText(/Call the plumber/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(props.onAdd).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(props.onBack).toHaveBeenCalledOnce();
});

it('says so when there are none, in Spanish too', () => {
  show({}, 'es');
  expect(screen.getByText('Todavía no tienes tareas.')).toBeTruthy();
});

it('shows loading, then an error', () => {
  show({ loading: true, error: 'Something went wrong' });
  expect(screen.getByText('Loading…')).toBeTruthy();
  expect(screen.getByText('Something went wrong')).toBeTruthy();
});

it('takes every word from the catalogs: en-XA leaves no plain English', () => {
  show({}, 'en-XA');
  expect(document.body.textContent).not.toMatch(/[A-Za-z]{2,}/);
});
