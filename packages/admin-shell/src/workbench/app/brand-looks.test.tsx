// The Brand step's looks of the product's own: where the work stands, read from the files and the
// Brand turn, and the step drawn while the agent works and once the three are there.
import type { StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { studioCatalog } from '../studio/i18n/index.ts';
import { ServedBrand } from '../studio/loop/ServedBrand.tsx';
import { looksPage } from '../studio/loop/ServedLooks.tsx';
import type { StudioActions } from './actions.ts';
import { looksProgress } from './brand-looks.ts';
import { loopFacts } from './test/loop-fixture.tsx';

type Plan = NonNullable<StudioState['plan']>;
type Look = NonNullable<Plan['looks']>[number];

const look = (id: string, name: string, base: string, brand: string): Look => ({
  id,
  name,
  base,
  line: `${name} says hello.`,
  voice: 'Short and plain.',
  type: 'Public Sans',
  radius: 8,
  colors: { 'brand-solid': brand, 'brand-tint': '#eeeeee', 'surface-page': '#ffffff' },
  preview: JSON.stringify({ base, change: { key: id } }),
});
const LOOKS = [
  look('paper', 'Paper and ink', 'warm', '#c2410c'),
  look('desk', 'Morning desk', 'clear', '#3f7d5a'),
  look('night', 'Night shift', 'bold', '#9d8cff'),
];

type Summary = NonNullable<StudioState['chats']>[number];
const brandTurn = (state: Summary['state']): Summary => ({
  id: 'chat-brand',
  title: 'brand',
  agent: 'claude',
  state,
});

/** A new product on the Brand step: no brand approved yet. */
function fresh(running: boolean, plan: Partial<Plan> = {}): StudioState {
  const state = loopFacts();
  if (!state.plan) throw new Error('fixture');
  state.plan = { ...state.plan, brand: null, ...plan };
  state.chats = running ? [brandTurn('running')] : [];
  return state;
}

const keys = (state: StudioState) =>
  looksProgress(state)?.work.map(({ key, state: at }) => `${key}:${at}`);

describe('where the looks stand', () => {
  it('has none for a product that neither has looks nor is making them', () => {
    expect(looksProgress(fresh(false))).toBeUndefined();
  });

  it('follows the study, the notes and the looks file, in order', () => {
    expect(keys(fresh(true))).toEqual([
      'study:running',
      'learn:waiting',
      'make:waiting',
      'draw:waiting',
    ]);
    const studying = fresh(true, { study: { products: ['jotwell'], skipped: 0, learned: false } });
    expect(keys(studying)?.[0]).toBe('study:running');
    expect(looksProgress(studying)?.products).toEqual(['jotwell']);
    const making = fresh(true, { study: { products: ['jotwell'], skipped: 0, learned: true } });
    expect(keys(making)).toEqual(['study:done', 'learn:done', 'make:running', 'draw:waiting']);
    const drawing = fresh(true, { looks: LOOKS });
    expect(keys(drawing)).toEqual(['study:done', 'learn:done', 'make:done', 'draw:running']);
    expect(looksProgress(drawing)?.stage).toBe('working');
  });

  it('is ready once the turn ends, and says where the study had gaps', () => {
    const whole = fresh(false, {
      looks: LOOKS,
      study: { products: ['a', 'b'], skipped: 0, learned: true },
    });
    expect(looksProgress(whole)).toMatchObject({ stage: 'ready' });
    expect(looksProgress(whole)?.gaps).toBeUndefined();
    const some = fresh(false, {
      looks: LOOKS,
      study: { products: ['a'], skipped: 2, learned: true },
    });
    expect(looksProgress(some)?.gaps).toBe('some');
    expect(keys(some)?.[0]).toBe('study:partial');
    expect(looksProgress(fresh(false, { looks: LOOKS }))?.gaps).toBe('none');
  });

  it('draws each look before it is applied, and the applied one as the product’s theme', () => {
    const state = fresh(false, { looks: LOOKS, themeKey: 'desk' });
    const cards = looksProgress(state)?.looks ?? [];
    expect(cards.map((card) => card.preview !== undefined)).toEqual([true, false, true]);
    expect(cards.every((card) => card.theme === '')).toBe(true);
  });
});

const t = (key: string, values?: Record<string, unknown>) =>
  createI18n({ catalogs: [studioCatalog] }).t('en', key, values);
const wrap = ({ children }: { children: ReactNode }) => (
  <I18nProvider translator={createI18n({ catalogs: [studioCatalog], locale: 'en' })}>
    {children}
  </I18nProvider>
);
const actions = { run: vi.fn() } as unknown as StudioActions;

describe('the Brand step with looks of the product’s own', () => {
  it('shows the progress and the products studied while the agent works, and no cards yet', () => {
    const state = fresh(true, {
      study: { products: ['jotwell', 'pennory'], skipped: 0, learned: false },
    });
    render(<ServedBrand state={state} actions={actions} />, { wrapper: wrap });
    expect(screen.getByRole('heading', { name: 'Making your brand' })).toBeTruthy();
    expect(screen.getByText('Studying products like Loop product')).toBeTruthy();
    expect(screen.getByText('2 products so far, at computer and phone width')).toBeTruthy();
    expect(screen.getByText('jotwell')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start from this one' })).toBeNull();
  });

  it('offers the three looks once ready, and a pick asks the agent to use that look', () => {
    const onStep = vi.fn();
    const state = fresh(false, {
      looks: LOOKS,
      study: { products: ['a', 'b'], skipped: 0, learned: true },
    });
    render(<ServedBrand state={state} actions={actions} onStep={onStep} />, { wrapper: wrap });
    expect(screen.getByRole('heading', { name: 'Three looks for Loop product' })).toBeTruthy();
    expect(screen.getByText('Paper and ink')).toBeTruthy();
    const picks = screen.getAllByRole('button', { name: 'Start from this one' });
    expect(picks).toHaveLength(3);
    fireEvent.click(picks[1] as HTMLElement);
    expect(onStep).toHaveBeenCalledWith(
      expect.objectContaining({ page: 'brand' }),
      t('studio.looks.use', { name: 'Morning desk' }),
    );
  });

  it('says so when the study reached no product', () => {
    render(<ServedBrand state={fresh(false, { looks: LOOKS })} actions={actions} />, {
      wrapper: wrap,
    });
    expect(screen.getByText(/could not reach any products from here/)).toBeTruthy();
  });

  it('approves a look by the starter it extends', () => {
    const state = fresh(false, { looks: LOOKS, themeKey: 'night' });
    const page = looksPage(state, looksProgress(state) as never, undefined, t);
    expect(page.brand.brandPick.id).toBe('night');
    expect(page.applied).toBe(true);
    expect(page.base('night')).toBe('bold');
    expect(page.base('paper')).toBe('warm');
  });
});
