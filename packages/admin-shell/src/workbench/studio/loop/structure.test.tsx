import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { readableText } from '../../../test/helpers.tsx';
import { StudioFrame } from '../frame/StudioFrame.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { LOOP_STAGES } from '../types.ts';
import { StructurePage, type StructurePlan } from './StructurePage.tsx';
import { stepState } from './step-state.ts';

const structure: StructurePlan = {
  rows: [
    { section: 'Sample section', screen: '/', who: 'sample audience', place: 'app', main: true },
    {
      section: 'Sample settings',
      screen: '/settings',
      who: 'sample audience',
      place: 'app',
      main: true,
    },
  ],
  notes: [
    'Sample nested screen: inside Sample section; Back to its list.',
    'Phone: tabs; wider: rail.',
  ],
};
function wrap(ui: React.ReactNode, locale: string) {
  return (
    <I18nProvider
      translator={createI18n({ catalogs: [adminCatalog, studioCatalog], locale, pseudo: true })}
    >
      {ui}
    </I18nProvider>
  );
}
it('pins the complete loop list, inserting only Structure', () => {
  expect(LOOP_STAGES).toEqual([
    'brief',
    'plan',
    'brand',
    'journeys',
    'structure',
    'prototype',
    'build',
    'release',
    'live',
  ]);
});
it.each(['en', 'es'])('draws Structure in the real frame and rail (%s)', (locale) => {
  const go = vi.fn();
  render(
    wrap(
      <StudioFrame
        product={{ name: 'Example', branch: 'main', agent: { name: 'Codex', line: '' } }}
        level="guide"
        rail={{ form: 'loop', stage: 'structure' }}
        page="structure"
        onGo={go}
        dark={false}
        layout="wide"
        agent={{ name: 'Codex', about: '', messages: [] }}
      >
        <StructurePage agent="Codex" structure={structure} journeys={[]} progress="drafted" />
      </StudioFrame>,
      locale,
    ),
  );
  const name = locale === 'es' ? 'Estructura' : 'Structure';
  const rail = screen.getByRole('navigation', {
    name: studioCatalog[locale]?.['studio.frame.rail.loop'],
  });
  const button = within(rail).getByRole('button', { name: new RegExp(`^${name}`) });
  fireEvent.click(button);
  expect(go).toHaveBeenCalledWith('structure');
});
it.each(['en', 'es', 'en-XA', 'ar-XB'])(
  'has translated questions, file columns and status (%s)',
  (locale) => {
    const view = render(
      wrap(
        <StructurePage agent="Codex" structure={structure} journeys={[]} progress="drafted" />,
        locale,
      ),
    );
    expect(screen.getAllByRole('columnheader')).toHaveLength(5);
    expect(view.container.textContent).not.toMatch(/studio\.(structure|frame)\./);
    if (locale.endsWith('XA') || locale.endsWith('XB')) {
      expect(
        readableText(view.container).filter((text) =>
          /^(What are|Which should|Who sees|Where does|First screen|Drafted|Section)$/.test(text),
        ),
      ).toEqual([]);
    }
  },
);
it('uses the decision function for absent, draft and saved cards', () => {
  expect(stepState('structure', [], undefined, false).progress).toBe('not-started');
  expect(stepState('structure', undefined, undefined, true).progress).toBe('drafted');
  expect(
    stepState(
      'structure',
      [],
      { phase: 'saved', files: ['plan/structure.md'], candidates: [], other: [] },
      true,
    ).progress,
  ).toBe('saved');
  expect(
    stepState('structure', [], { phase: 'saved', files: [], candidates: [], other: [] }, false)
      .saved,
  ).toBe(false);
});
it('offers a draft without inventing sections when the file or journeys are absent', () => {
  const start = vi.fn();
  const next = vi.fn();
  render(
    wrap(
      <StructurePage
        agent="Codex"
        journeys={[]}
        progress="not-started"
        onStart={start}
        onNext={next}
      />,
      'en',
    ),
  );
  expect(screen.getByText('Not started')).toBeTruthy();
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.getByText(/No journeys are listed yet/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Draft structure from journeys' }));
  expect(start.mock.calls[0]?.[0]).toBe('Draft structure from journeys');
  const button = screen.getByRole('button', { name: 'Looks right. Make the prototype' });
  expect(button).toHaveProperty('disabled', true);
  fireEvent.click(button);
  expect(next).not.toHaveBeenCalled();
});
it('lets a person correct a refusal and keeps the next step closed', () => {
  const start = vi.fn();
  const next = vi.fn();
  render(
    wrap(
      <StructurePage
        agent="Codex"
        journeys={[{ role: 'Member', names: ['Write a note'] }]}
        progress="drafted"
        problem="Archive needs a first screen."
        onStart={start}
        onNext={next}
      />,
      'en',
    ),
  );
  expect(screen.getByRole('alert').textContent).toContain('Archive');
  expect(screen.getByText('Write a note')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Correct structure in chat' }));
  expect(start.mock.calls[0]?.[0]).toBe('Correct structure in chat');
  expect(screen.getByRole('button', { name: 'Looks right. Make the prototype' })).toHaveProperty(
    'disabled',
    true,
  );
});
it('keeps a drafted file gated until the shared save is complete', () => {
  const next = vi.fn();
  const view = (saved: boolean) =>
    wrap(
      <StructurePage
        agent="Codex"
        journeys={[]}
        structure={structure}
        progress={saved ? 'saved' : 'drafted'}
        draft={{
          save: {
            state: saved ? 'saved' : 'unknown',
            files: ['plan/structure.md'],
            branch: 'main',
          },
        }}
        onNext={next}
      />,
      'en',
    );
  const rendered = render(view(false));
  const button = () => screen.getByRole('button', { name: 'Looks right. Make the prototype' });
  expect(button()).toHaveProperty('disabled', true);
  rendered.rerender(view(true));
  expect(button()).toHaveProperty('disabled', false);
  fireEvent.click(button());
  expect(next).toHaveBeenCalledOnce();
});
