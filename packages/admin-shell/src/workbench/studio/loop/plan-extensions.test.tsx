import type { StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { planProps } from '../../app/loop.ts';
import { studioCatalog } from '../i18n/index.ts';
import { PlanPage } from './PlanPage.tsx';

const renderIn = (ui: React.ReactElement, locale = 'en') =>
  render(
    <I18nProvider translator={createI18n({ catalogs: [adminCatalog, studioCatalog], locale })}>
      {ui}
    </I18nProvider>,
  );

const state = {
  product: { name: 'shop' },
  agents: { file: { default: 'claude' } },
  plan: {
    brief: null,
    milestones: [{ name: 'M1 Text the shop', changes: ['C-001'] }],
    changes: [],
    journeys: [],
    brand: null,
    extensions: [
      { kind: 'use', name: 'uploads', why: 'photos on each job' },
      { kind: 'build to share', name: 'sms', why: 'texting customers', extra: 'about half a day' },
      { kind: 'build to share', name: 'reviews' },
      { kind: 'product only', name: 'quotes' },
    ],
  },
} as unknown as StudioState;

describe('the plan page’s extensions, by kind', () => {
  it('groups the plan file’s lines by kind, with the extra cost of building to share', () => {
    const sample = planProps(state);
    expect(sample.extensions.map((e) => e.kind)).toEqual([
      'use',
      'build to share',
      'build to share',
      'product only',
    ]);
    renderIn(<PlanPage sample={sample} />);
    expect(screen.getByText('Use · 1')).toBeTruthy();
    expect(screen.getByText('Build to share · 2')).toBeTruthy();
    expect(screen.getByText('This product only · 1')).toBeTruthy();
    expect(screen.queryByText(/Improve ·/)).toBeNull();
    expect(screen.getByText('Extra to share: about half a day')).toBeTruthy();
    expect(screen.getByText('photos on each job')).toBeTruthy();
    // A plan line is no library pick: no publisher, price or picker.
    expect(screen.queryByText('Picked by the agent')).toBeNull();
    expect(screen.queryByText('Free')).toBeNull();
  });

  it('says the same in Spanish', () => {
    renderIn(<PlanPage sample={planProps(state)} />, 'es');
    expect(screen.getByText('Construir para compartir · 2')).toBeTruthy();
    expect(screen.getByText('Extra por compartir: about half a day')).toBeTruthy();
  });

  it('shows no extensions panel without the file', () => {
    const none = { ...state, plan: { ...state.plan, extensions: undefined } } as StudioState;
    renderIn(<PlanPage sample={planProps(none)} />);
    expect(screen.queryByText('Extensions')).toBeNull();
  });
});
