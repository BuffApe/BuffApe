import type { StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { studioActions } from '../../app/actions.ts';
import { StudioPages } from '../../app/pages.tsx';
import { studioCatalog } from '../i18n/index.ts';
import loopEs from '../i18n/loop.es.json' with { type: 'json' };

function facts(): StudioState {
  return {
    product: { name: 'Orders', branch: 'main' },
    agents: { file: null, found: [] },
    stack: { state: 'stopped', app: '', api: '', admin: '' },
    runs: {},
    seeds: [],
    plan: {
      brief: null,
      brand: null,
      milestones: [{ name: 'First', changes: ['C-001'] }],
      changes: [
        {
          id: 'C-001',
          title: 'Explain cancellation',
          milestone: 'First',
          type: 'feature',
          dependsOn: [],
          touches: [],
          branch: 'change/C-001-cancel',
          state: 'planned',
          file: 'plan/changes/C-001-cancel.md',
          goal: 'Explain the deadline',
          scope: ['Show contact details'],
          screens: ['Order detail'],
          data: ['Read status'],
          steps: ['Open order'],
          checks: ['Opening never cancels'],
          done: ['pnpm verify'],
        },
      ],
      journeys: [
        {
          role: 'Customer',
          where: 'app',
          names: ['Cancel', 'Read'],
          steps: { Cancel: ['Open', 'Call'], Read: ['Open'] },
          details: [
            {
              name: 'Cancel',
              base: 'Confirmed order',
              alternate: ['Shop records cancellation'],
              failure: ['No answer: keep confirmed'],
              end: 'Only a recorded cancellation changes status',
            },
          ],
        },
      ],
    },
  };
}
function view(page: 'plan' | 'journeys', state = facts(), locale = 'en') {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale, pseudo: true });
  const post = vi.fn(async () => ({}));
  return {
    post,
    ...render(
      <I18nProvider translator={translator}>
        <StudioPages state={state} page={page} actions={studioActions(post)} />
      </I18nProvider>,
    ),
  };
}

it.each(['en', 'es'])('FU34 opens every saved change section read-only in %s', (locale) => {
  const r = view('plan', facts(), locale);
  fireEvent.click(screen.getByRole('button', { name: /C-001/ }));
  for (const text of [
    'Explain the deadline',
    'Show contact details',
    'Order detail',
    'Read status',
    'Opening never cancels',
  ])
    expect(screen.getByText(text)).toBeTruthy();
  expect(screen.getByText('pnpm verify')).toBeTruthy();
  expect(screen.getAllByRole('heading', { level: 3 }).length).toBeGreaterThanOrEqual(6);
  expect(r.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /C-001/ }));
  expect(screen.queryByText('Explain the deadline')).toBeNull();
});

it.each(['en', 'es'])(
  'FU34 opens a journey with separate failure and final outcome in %s',
  (locale) => {
    const r = view('journeys', facts(), locale);
    const read = screen.getAllByRole('button', {
      name: locale === 'en' ? 'Read the journey' : 'Leer el recorrido',
    });
    fireEvent.click(read[0] as HTMLElement);
    expect(
      screen.getByRole('region', { name: locale === 'en' ? 'Failure path' : 'Ruta de fallo' })
        .textContent,
    ).toContain('No answer: keep confirmed');
    expect(
      screen.getByRole('region', { name: locale === 'en' ? 'End state' : 'Estado final' })
        .textContent,
    ).toContain('Only a recorded cancellation changes status');
    expect(screen.getByText('Confirmed order')).toBeTruthy();
    expect(screen.getByText('Shop records cancellation')).toBeTruthy();
    expect(screen.getByText('plan/journeys.md')).toBeTruthy();
    fireEvent.click(read[1] as HTMLElement);
    expect(screen.getAllByRole('note')).toHaveLength(1);
    fireEvent.click(read[0] as HTMLElement);
    expect(screen.queryByText('No answer: keep confirmed')).toBeNull();
    expect(read[1]?.getAttribute('aria-expanded')).toBe('true');
    expect(r.post).not.toHaveBeenCalled();
  },
);

it.each(['en', 'es'])(
  'FU34 omits empty/absent sections and names them honestly in %s',
  (locale) => {
    const state = facts();
    const change = state.plan?.changes[0];
    if (!change) throw new Error('fixture');
    delete change.screens;
    change.data = [' '];
    view('plan', state, locale);
    fireEvent.click(screen.getByRole('button', { name: /C-001/ }));
    const note = screen.getByRole('note');
    expect(note.textContent).toContain(locale === 'en' ? 'Screens and Data' : 'Pantallas y Datos');
    expect(screen.queryByRole('heading', { name: locale === 'en' ? 'Data' : 'Datos' })).toBeNull();
    expect(screen.queryByText('Read status')).toBeNull();
  },
);

it.each(['en', 'es', 'en-XA', 'ar-XB'])(
  'FU34 renders long paths and hostile saved text as wrapping text in %s',
  (locale) => {
    const state = facts();
    const change = state.plan?.changes[0];
    if (!change) throw new Error('fixture');
    const hostile = '<img src=x onerror=alert(1)><script>bad()</script>';
    change.goal = hostile;
    change.scope = ['Long saved prose. '.repeat(120)];
    change.file = `plan/changes/${'long-path/'.repeat(50)}C-001.md`;
    const r = view('plan', state, locale);
    fireEvent.click(screen.getByRole('button', { name: /C-001/ }));
    expect(screen.getByText(hostile)).toBeTruthy();
    expect(r.container.querySelector('img,script')).toBeNull();
    expect(screen.getByText(change.file).getAttribute('style')).toContain(
      'overflow-wrap: anywhere',
    );
    expect(screen.getByText((change.scope[0] as string).trim()).textContent).toBe(change.scope[0]);
  },
);

it('FU34 preserves combined paths without claiming they were separately saved', () => {
  const state = facts();
  const role = state.plan?.journeys[0];
  if (!role) throw new Error('fixture');
  role.details = [{ name: 'Cancel', branches: ['Too late; already cancelled'] }];
  view('journeys', state);
  fireEvent.click(screen.getAllByRole('button', { name: 'Read the journey' })[0] as HTMLElement);
  const paths = screen.getByRole('region', { name: 'Branches and failures' });
  expect(within(paths).getByText('Too late; already cancelled')).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Failure path' })).toBeNull();
});

it.each(['en', 'es'])(
  'FU34 names the source when clipped text or lists continue in %s',
  (locale) => {
    const state = facts();
    const change = state.plan?.changes[0];
    if (!change) throw new Error('fixture');
    change.truncated = true;
    change.goal = 'x'.repeat(4000);
    change.data = Array(100).fill('Saved item');
    view('plan', state, locale);
    fireEvent.click(screen.getByRole('button', { name: /C-001/ }));
    expect(screen.getByRole('note').textContent).toContain(
      locale === 'en' ? 'continues in the file' : 'continúa en el archivo',
    );
    expect(screen.getByText(change.file as string)).toBeTruthy();
  },
);

it.each(['en', 'es'])('FU34 never calls a capped journey row or field unsaved in %s', (locale) => {
  const state = facts();
  const role = state.plan?.journeys[0];
  if (!role) throw new Error('fixture');
  role.names = ['Capped field', 'Journey 101'];
  role.details = [{ name: 'Capped field', base: 'Saved prefix', truncated: true }];
  role.detailsTruncated = true;
  view('journeys', state, locale);
  const read = screen.getAllByRole('button', {
    name: locale === 'en' ? 'Read the journey' : 'Leer el recorrido',
  });
  for (const button of read) fireEvent.click(button);
  expect(screen.getAllByRole('note')).toHaveLength(2);
  for (const note of screen.getAllByRole('note')) {
    expect(note.textContent).toContain(
      locale === 'en' ? 'continues in the file' : 'continúa en el archivo',
    );
    expect(note.textContent).not.toContain(locale === 'en' ? 'Not saved' : 'No se guard');
  }
});

it('FU34 keeps Spanish detail words free of replacement characters and question marks within words', () => {
  for (const [key, value] of Object.entries(loopEs)) {
    if (key.startsWith('studio.loop.planning.detail.'))
      expect(value).not.toMatch(/\p{L}\?\p{L}|\ufffd/u);
  }
  expect(loopEs['studio.loop.planning.detail.missing']).toContain('guard\u00f3');
  expect(loopEs['studio.loop.planning.detail.missing']).toContain('continuaci\u00f3n');
});
