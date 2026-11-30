import { studioStateSchema } from '@buffcore/contracts/workbench';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import en from '../studio/i18n/work.en.ts';
import es from '../studio/i18n/work.es.json';
import { StudioRoot } from './mount.tsx';
import { loopFacts } from './test/loop-fixture.tsx';

it.each(['en', 'es'])(
  'mounted mixed Studio shows the first-load refusal and preserves legacy coding (%s)',
  async (locale) => {
    const message =
      locale === 'es'
        ? 'las versiones de hitos llegan con AP1.2'
        : 'milestone versions arrive with AP1.2';
    const state = loopFacts();
    const first = state.plan?.changes[0];
    if (!first) throw new Error('Fixture change');
    state.product.branch = 'change/C-002';
    state.plan?.changes.push({
      ...first,
      id: 'C-002',
      title: 'Keyed change',
      milestone: 'M-001',
      branch: 'change/C-002',
    });
    state.versions?.push({ change: 'C-002', versions: [], approvalRefusal: message });
    const parsed = studioStateSchema.parse(state);
    const fetch = vi.fn(async (path: string) => {
      if (path === '/api/studio') return Response.json(parsed);
      if (path === '/api/state') return Response.json({ prototypeHome: false });
      return Response.json({}, { status: 404 });
    });
    render(
      <StudioRoot
        token="fixture"
        locale={locale}
        fetch={fetch as typeof globalThis.fetch}
        every={60_000}
      />,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: locale === 'es' ? 'Prototipo' : 'Prototype' }),
    );
    const approval = await screen.findByRole('button', {
      name: (name) => /^(Approve|Aprobar)/.test(name) && name.includes(message),
    });
    expect(approval.textContent).toContain(message);
    expect(approval).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: locale === 'es' ? 'Trabajo' : 'Work' }));
    fireEvent.click(screen.getByRole('button', { name: /^(Choose|Elegir) C-002/ }));
    expect(screen.getByText(message)).toBeTruthy();
    expect(document.querySelector('[data-prerequisite="unapproved"]')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^(Choose|Elegir) C-001/ }));
    expect(
      screen.getByRole('button', { name: (locale === 'es' ? es : en)['studio.work.compose'] }),
    ).toHaveProperty('disabled', false);
    expect(screen.queryByText(message)).toBeNull();
  },
);
