import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { studioCatalog } from '../i18n/index.ts';
import { StructurePage, type StructurePlan } from './StructurePage.tsx';

const structure: StructurePlan = {
  rows: [
    { section: 'Notes', screen: '/', who: 'members', place: 'app', main: true },
    {
      section: 'Billing',
      screen: '/billing',
      who: 'members',
      place: 'app',
      main: true,
      planned: 'C-020',
    },
    { section: 'Settings', screen: 'Settings', who: 'staff', place: 'console', main: false },
  ],
  notes: ['Note detail: inside Notes; Back to its list.'],
};

function page(locale: string, plan: StructurePlan | null) {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  render(
    <I18nProvider translator={translator}>
      <StructurePage agent="Synthetic agent" structure={plan} journeys={[]} progress="drafted" />
    </I18nProvider>,
  );
  return translator.forLocale(locale);
}

it.each(['en', 'es'])('answers each question from the structure file (%s)', (locale) => {
  const t = page(locale, structure);
  const questions = screen.getByText(t('studio.structure.questions')).closest('section');
  if (!questions) throw new Error('Missing questions panel');
  const panel = within(questions as HTMLElement);
  const list = (items: string[]) =>
    new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(items);
  expect(panel.getByText(list(['Notes', 'Billing', 'Settings']))).toBeTruthy();
  expect(
    panel.getByText(
      t('studio.structure.a.main', { sections: list(['Notes', 'Billing']), first: 'Notes' }),
    ),
  ).toBeTruthy();
  expect(
    panel.getByText(t('studio.structure.a.people', { who: 'staff', sections: 'Settings' })),
  ).toBeTruthy();
  expect(
    panel.getByText(t('studio.structure.a.screen', { section: 'Notes', screen: '/' })),
  ).toBeTruthy();
  expect(
    panel.getByText(
      t('studio.structure.a.planned', { section: 'Billing', screen: '/billing', change: 'C-020' }),
    ),
  ).toBeTruthy();
  expect(panel.queryByText(t('studio.structure.a.none'))).toBeNull();
  // The file's table marks the planned row until its route exists.
  expect(screen.getByText(t('studio.structure.planned', { change: 'C-020' }))).toBeTruthy();
});

it.each(['en', 'es'])('sends every unanswered question to the chat (%s)', (locale) => {
  const t = page(locale, null);
  expect(screen.getAllByText(t('studio.structure.a.none'))).toHaveLength(4);
});

it.each(['en', 'es'])('answers a section and screen shared by two rows once (%s)', (locale) => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const row = { section: 'Notes', screen: '/', place: 'app', main: true };
  const t = page(locale, {
    rows: [
      { ...row, who: 'members' },
      { ...row, who: 'staff' },
    ],
    notes: [],
  });
  const answer = t('studio.structure.a.screen', { section: 'Notes', screen: '/' });
  expect(screen.getAllByText(answer)).toHaveLength(1);
  expect(errors.mock.calls.some((call) => String(call[0]).includes('same key'))).toBe(false);
  errors.mockRestore();
});
