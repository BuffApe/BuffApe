import type { StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { workbenchCatalog } from '../catalog.ts';
import { LevelChoices } from '../studio/frame/LevelChoices.tsx';
import { studioCatalog } from '../studio/i18n/index.ts';
import { type LevelFacts, useLevelChoice } from './level-choice.tsx';
import { StudioApp } from './StudioApp.tsx';

const catalogs = [adminCatalog, workbenchCatalog, studioCatalog];

describe.each(['en', 'es'])('%s: FU36 save and rights regressions', (locale) => {
  const translator = createI18n({ catalogs, locale });
  const t = (key: string) => translator.t(locale, key);

  it('MUST2: explains failed index cleanup beside the levels the server reports', async () => {
    let answer!: (value: unknown) => void;
    const answered = new Promise((done) => {
      answer = done;
    });
    const save = vi.fn().mockResolvedValueOnce({ ok: true }).mockReturnValueOnce(answered);
    const { result, rerender } = renderHook(({ facts }) => useLevelChoice(facts, save, 'session'), {
      initialProps: {
        facts: { working: 'guide', committed: 'guide', effective: 'guide' } as LevelFacts,
      },
    });
    await act(() => result.current.choose('guide'));
    act(() => {
      void result.current.choose('auto');
    });
    // The page reads once more before it hands the answer back: main holds the choice.
    rerender({ facts: { working: 'auto', committed: 'auto', effective: 'auto' } });
    await act(async () =>
      answer({ ok: false, commit: 'committed-level', detail: 'index failure' }),
    );
    expect(result.current.choice).toMatchObject({
      proposed: 'auto',
      committed: 'auto',
      effective: 'auto',
      status: 'partial',
    });
    const { container } = render(
      <I18nProvider translator={translator}>
        <LevelChoices store={result.current.choice} onLevel={() => {}} />
      </I18nProvider>,
    );
    expect(container.querySelector('[data-level="committed"] strong')?.textContent).toBe(
      t('studio.level.level.auto'),
    );
    // One line on the surface; the plain note and the server's own words wait in Details.
    expect(screen.getByRole('alert').textContent).toBe(
      locale === 'en' ? 'Saved, with a note in Details.' : 'Guardado, con una nota en Detalles.',
    );
    expect(
      screen.getByText(locale === 'en' ? 'Saved, with a note.' : 'Guardado, con una nota.'),
    ).toBeTruthy();
    expect(container.querySelector('[data-reason]')?.textContent).toBe('index failure');
  });

  it('shows a reason that names a file outside the save whole, and counts those files', async () => {
    let answer!: (value: unknown) => void;
    const save = vi.fn().mockReturnValueOnce(
      new Promise((done) => {
        answer = done;
      }),
    );
    // The hook refusal names an edited hook that is also a changed file outside this save.
    const reason = 'Repository hooks were edited: ".githooks/pre-commit". Nothing was committed.';
    const reply = { ok: false, other: ['.githooks/pre-commit', 'src/a.ts'], detail: reason };
    const { result } = renderHook(({ facts }) => useLevelChoice(facts, save, 'session'), {
      initialProps: {
        facts: { working: 'guide', committed: 'guide', effective: 'guide' } as LevelFacts,
      },
    });
    act(() => {
      void result.current.choose('auto');
    });
    await act(async () => answer(reply));
    expect(result.current.choice).toMatchObject({ status: 'refused', other: 2, detail: reason });
    expect(result.current.choice.unconfirmed).toBeUndefined();
    const { container } = render(
      <I18nProvider translator={translator}>
        <LevelChoices store={result.current.choice} onLevel={() => {}} />
      </I18nProvider>,
    );
    expect(screen.getByText(t('studio.level.why'))).toBeTruthy();
    expect(container.querySelector('[data-reason]')?.textContent).toBe(reason);
    expect(screen.getByText(translator.t(locale, 'studio.level.other', { count: 2 }))).toBeTruthy();
    expect(container.textContent).not.toContain('src/a.ts');
    expect(container.querySelector('[data-unconfirmed]')).toBeNull();
  });

  it.each([
    ['throws', () => Promise.reject(new Error('offline'))],
    ['answers nothing readable', () => Promise.resolve(undefined)],
    ['answers without ok or a refusal', () => Promise.resolve({ commit: 'abc' })],
  ])('says the studio could not confirm a save that %s', async (_, reply) => {
    const save = vi.fn(reply);
    const { result } = renderHook(({ facts }) => useLevelChoice(facts, save, 'session'), {
      initialProps: {
        facts: { working: 'guide', committed: 'guide', effective: 'guide' } as LevelFacts,
      },
    });
    await act(() => result.current.choose('auto'));
    expect(result.current.choice).toMatchObject({ status: 'refused', unconfirmed: true });
    const { container } = render(
      <I18nProvider translator={translator}>
        <LevelChoices store={result.current.choice} onLevel={() => {}} />
      </I18nProvider>,
    );
    // The line keeps "Couldn't save."; Details says the save may have landed.
    expect(screen.getByRole('alert').textContent).toContain(t('studio.level.status.refused'));
    expect(container.querySelector('[data-unconfirmed]')?.textContent).toBe(
      t('studio.level.unconfirmed'),
    );
  });

  it('reads a bare refusal as an answer, with its words', async () => {
    const save = vi.fn().mockResolvedValueOnce({ error: 'Only the owner can change this.' });
    const { result } = renderHook(({ facts }) => useLevelChoice(facts, save, 'session'), {
      initialProps: {
        facts: { working: 'guide', committed: 'guide', effective: 'guide' } as LevelFacts,
      },
    });
    await act(() => result.current.choose('auto'));
    expect(result.current.choice).toMatchObject({
      status: 'refused',
      detail: 'Only the owner can change this.',
    });
    expect(result.current.choice.unconfirmed).toBeUndefined();
  });

  it('MUST3: a hosted viewer without settings cannot choose or post a level', async () => {
    const state: StudioState = {
      viewer: { name: 'Reader', role: 'reader', own: true, rights: ['read:agents'] },
      product: { name: 'Fixture', branch: 'main' },
      agents: { file: { default: 'claude', work: {}, level: 'guide' }, found: [] },
      stack: { state: 'stopped', app: '', admin: '', api: '' },
      runs: {},
      seeds: [],
    };
    const fetch = vi.fn(async (path: string) => Response.json(path === '/api/studio' ? state : {}));
    render(
      <I18nProvider translator={translator}>
        <StudioApp
          token="hosted"
          fetch={fetch as typeof globalThis.fetch}
          every={60_000}
          dark={false}
          onDark={() => {}}
        />
      </I18nProvider>,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: new RegExp(`^${t('studio.level.choices')}`) }),
    );
    const dialog = screen.getByRole('dialog');
    for (const level of ['auto', 'guide', 'review', 'lead']) {
      const button = within(dialog).getByRole('button', { name: t(`studio.level.level.${level}`) });
      expect(button).toHaveProperty('disabled', true);
      fireEvent.click(button);
      expect(button.getAttribute('aria-describedby')).toContain('studio-level-right');
    }
    expect(
      within(dialog).getByText(
        locale === 'en'
          ? 'Changing the development level requires the settings right.'
          : 'Cambiar el nivel de desarrollo requiere el permiso settings.',
      ),
    ).toBeTruthy();
    expect(fetch.mock.calls.some(([path]) => path === '/api/level')).toBe(false);
  });
});
