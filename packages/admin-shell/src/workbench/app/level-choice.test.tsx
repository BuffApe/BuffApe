import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { workbenchCatalog } from '../catalog.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { LEVELS, type Level } from '../studio/types.ts';
import { type LevelFacts, useLevelChoice } from './level-choice.tsx';
import { StudioApp } from './StudioApp.tsx';
import { levelServer } from './test/level-server.ts';

const deferred = () => {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
const served = (working: Level, committed?: Level, effective?: Level): LevelFacts => ({
  working,
  committed,
  effective,
});

describe('served level facts', () => {
  it('shows the server committed and effective levels as they are, never a guess from the working copy', () => {
    const save = vi.fn();
    for (const working of LEVELS)
      for (const committed of LEVELS)
        for (const effective of LEVELS) {
          const { result, unmount } = renderHook(() =>
            useLevelChoice(served(working, committed, effective), save, 'one'),
          );
          expect(result.current.choice).toMatchObject({ proposed: working, committed, effective });
          expect(result.current.choice.status).toBe(working === committed ? 'saved' : 'unsaved');
          unmount();
        }
  });

  it('reads not confirmed when the server does not report the levels, saved or not', async () => {
    const save = vi.fn(async () => ({ ok: true }));
    const { result } = renderHook(() => useLevelChoice(served('auto'), save, 'one'));
    // The working copy alone says nothing about which level is selected.
    expect(result.current.choice).toEqual({ status: 'unknown' });
    await act(() => result.current.choose('auto'));
    expect(result.current.choice.committed).toBeUndefined();
    expect(result.current.choice.effective).toBeUndefined();
    expect(result.current.choice.status).toBe('unknown');
  });

  it('keeps the request in flight and the refused or partial answer, with the server levels beside them', async () => {
    const pending = deferred();
    const partial = deferred();
    const save = vi
      .fn()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ ok: false })
      .mockReturnValueOnce(partial.promise)
      .mockResolvedValueOnce({ ok: true });
    const { result, rerender } = renderHook(({ facts }) => useLevelChoice(facts, save, 'one'), {
      initialProps: { facts: served('guide', 'guide', 'guide') },
    });
    act(() => {
      void result.current.choose('auto');
    });
    expect(result.current.choice).toMatchObject({
      proposed: 'auto',
      committed: 'guide',
      effective: 'guide',
      status: 'pending',
    });
    // A second request waits for the first.
    act(() => {
      void result.current.choose('lead');
    });
    expect(save).toHaveBeenCalledTimes(1);
    rerender({ facts: served('auto', 'guide', 'guide') });
    await act(async () => pending.resolve({ ok: false }));
    // The route wrote the draft before it was refused: the file says auto, main still says guide.
    expect(result.current.choice).toMatchObject({
      proposed: 'auto',
      committed: 'guide',
      effective: 'guide',
      status: 'refused',
    });
    await act(() => result.current.choose('auto'));
    expect(result.current.choice).toMatchObject({ committed: 'guide', status: 'refused' });
    act(() => {
      void result.current.choose('auto');
    });
    // The page reads once more before it hands an answer back: main holds the partial save.
    rerender({ facts: served('auto', 'auto', 'auto') });
    await act(async () => partial.resolve({ ok: false, commit: 'abc' }));
    expect(result.current.choice).toMatchObject({ committed: 'auto', effective: 'auto' });
    expect(result.current.choice.status).toBe('partial');
    await act(() => result.current.choose('auto'));
    expect(result.current.choice.status).toBe('saved');
  });

  // FU36 fix 11 (L1, L2): the answer is about main, so the working copy alone never ends it.
  it('keeps a refused answer while only the working copy moves, and forgets it once main moves', async () => {
    const save = vi.fn().mockResolvedValue({ ok: false });
    const { result, rerender } = renderHook(({ facts }) => useLevelChoice(facts, save, 'one'), {
      initialProps: { facts: served('guide', 'guide', 'guide') },
    });
    await act(() => result.current.choose('auto'));
    expect(result.current.choice).toMatchObject({ proposed: 'auto', status: 'refused' });
    // A read sees the draft the refused save wrote.
    rerender({ facts: served('auto', 'guide', 'guide') });
    expect(result.current.choice.status).toBe('refused');
    // The file is restored (git checkout): main never held the choice, so the refusal still holds.
    rerender({ facts: served('guide', 'guide', 'guide') });
    expect(result.current.choice).toMatchObject({ proposed: 'auto', status: 'refused' });
    // Another person commits another level: main moved on, and the refusal does not come back.
    rerender({ facts: served('lead', 'lead', 'lead') });
    expect(result.current.choice).toMatchObject({ proposed: 'lead', status: 'saved' });
    rerender({ facts: served('guide', 'guide', 'guide') });
    expect(result.current.choice).toMatchObject({ proposed: 'guide', status: 'saved' });
  });

  it('keeps a partial answer while main holds the choice, whatever the working copy says (L3)', async () => {
    const answer = deferred();
    const save = vi.fn().mockReturnValueOnce(answer.promise);
    const { result, rerender } = renderHook(({ facts }) => useLevelChoice(facts, save, 'one'), {
      initialProps: { facts: served('guide', 'guide', 'guide') },
    });
    act(() => {
      void result.current.choose('auto');
    });
    rerender({ facts: served('auto', 'auto', 'auto') });
    await act(async () => answer.resolve({ ok: false, commit: 'abc', detail: 'index' }));
    // Another viewer's refused save leaves its draft: main still holds Autopilot.
    rerender({ facts: served('lead', 'auto', 'lead') });
    expect(result.current.choice).toMatchObject({
      proposed: 'auto',
      committed: 'auto',
      status: 'partial',
      detail: 'index',
    });
    rerender({ facts: served('lead', 'lead', 'lead') });
    expect(result.current.choice).toMatchObject({ proposed: 'lead', status: 'saved' });
  });

  it.each([
    ['refused', { ok: false }, 'guide'],
    ['partial', { ok: false, commit: 'abc' }, 'auto'],
  ] as const)(
    'drops a %s answer once a read settles it: it does not return when main moves again',
    async (status, reply, main) => {
      const answer = deferred();
      const save = vi.fn().mockReturnValueOnce(answer.promise);
      const { result, rerender } = renderHook(({ facts }) => useLevelChoice(facts, save, 'one'), {
        initialProps: { facts: served('guide', 'guide', 'guide') },
      });
      act(() => {
        void result.current.choose('auto');
      });
      // The read the page makes before it hands the answer back: the draft is written, and main
      // holds it only when the save committed it.
      rerender({ facts: served('auto', main, main) });
      await act(async () => answer.resolve(reply));
      expect(result.current.choice.status).toBe(status);
      // Main holds the choice: a refusal is settled, a partial save still holds.
      rerender({ facts: served('auto', 'auto', 'auto') });
      expect(result.current.choice.status).toBe(status === 'refused' ? 'saved' : 'partial');
      // Main moves off the choice (reset --soft): nothing is told, it is not saved yet.
      rerender({ facts: served('auto', 'guide', 'guide') });
      expect(result.current.choice.status).toBe('unsaved');
      // Another person commits the same level: saved, with nothing from the old answer.
      rerender({ facts: served('auto', 'auto', 'auto') });
      expect(result.current.choice.status).toBe('saved');
    },
  );

  it.each([undefined, {}, { ok: 'true' }, { error: 'refused' }])(
    'does not confirm malformed or missing answers: %j',
    async (answer) => {
      const { result } = renderHook(() =>
        useLevelChoice(served('guide', 'guide', 'guide'), async () => answer, 'one'),
      );
      await act(() => result.current.choose('auto'));
      expect(result.current.choice).toMatchObject({ proposed: 'auto', status: 'refused' });
    },
  );

  it('handles a failed request and ignores late success from an earlier session or unmounted view', async () => {
    const pending = deferred();
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockReturnValue(pending.promise);
    const { result, rerender, unmount } = renderHook(
      ({ session }) => useLevelChoice(served('guide', 'guide', 'guide'), save, session),
      { initialProps: { session: 'one' } },
    );
    await act(() => result.current.choose('auto'));
    expect(result.current.choice.status).toBe('refused');
    act(() => {
      void result.current.choose('auto');
    });
    rerender({ session: 'two' });
    await act(async () => pending.resolve({ ok: true }));
    expect(result.current.choice).toMatchObject({ proposed: 'guide', status: 'saved' });
    act(() => {
      void result.current.choose('lead');
    });
    unmount();
    await act(async () => {});
  });
});

type Answer = (path: string, init?: RequestInit) => Promise<Response>;

describe.each(['en', 'es'])('%s: the real studio', (locale) => {
  const translator = createI18n({
    locale,
    catalogs: [adminCatalog, workbenchCatalog, studioCatalog],
  });
  const t = (key: string, values?: Record<string, string>) => translator.t(locale, key, values);
  const mount = (server: ReturnType<typeof levelServer>, every = 60_000) =>
    render(
      <I18nProvider translator={translator}>
        <StudioApp
          token="fixture"
          fetch={server.fetch}
          every={every}
          dark={false}
          onDark={() => {}}
        />
      </I18nProvider>,
    );
  const barName = new RegExp(`^${t('studio.level.choices')}`);
  const openSheet = async () => {
    fireEvent.click(await screen.findByRole('button', { name: barName }));
    // The pill opens its menu; More options opens the full sheet.
    fireEvent.click(screen.getByRole('button', { name: t('studio.level.menu.more') }));
    return screen.getByRole('dialog');
  };
  // The selected level is the pressed row; the levels in effect and saved are in Details.
  const row = (dialog: HTMLElement, kind: string) =>
    kind === 'proposed'
      ? (dialog.querySelector('[aria-pressed="true"]')?.getAttribute('aria-label') ??
        t('studio.level.unknown'))
      : dialog.querySelector(`[data-level="${kind}"] strong`)?.textContent;
  const bar = () => document.querySelector('button[aria-haspopup="dialog"]')?.textContent ?? '';
  const door = () =>
    screen.queryAllByRole('img', { name: t('studio.level.autoDoor'), hidden: true });

  it('retains the proposed choice, shows a refused upgrade as not in effect and retries only the level', async () => {
    const server = levelServer();
    const pending = deferred();
    let attempts = 0;
    const answer = server.calls.getMockImplementation() as Answer;
    server.calls.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/level' && ++attempts === 2) {
        server.working = (JSON.parse(String(init?.body)) as { level: Level }).level;
        await pending.promise;
        return Response.json({ ok: false }, { status: 409 });
      }
      return answer(path, init);
    });
    mount(server);
    const dialog = await openSheet();
    fireEvent.click(within(dialog).getByRole('button', { name: t('studio.level.level.guide') }));
    await within(dialog).findByText(t('studio.level.status.saved'));
    fireEvent.click(within(dialog).getByRole('button', { name: t('studio.level.level.auto') }));
    expect(within(dialog).getByText(t('studio.level.status.pending'))).toBeTruthy();
    expect(
      within(dialog)
        .getByRole('button', { name: t('studio.level.level.auto') })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    await act(async () => pending.resolve(undefined));
    await within(dialog).findByRole('alert');
    // The server's facts: main still has You drive, so nothing more is in effect.
    await waitFor(() => expect(row(dialog, 'committed')).toBe(t('studio.level.level.guide')));
    expect(row(dialog, 'effective')).toBe(t('studio.level.level.guide'));
    // The one line says the save failed and which level is still in effect.
    expect(within(dialog).getByRole('alert').textContent).toBe(
      `${t('studio.level.status.refused')} ${t('studio.level.still', { level: t('studio.level.level.guide') })}`,
    );
    fireEvent.click(within(dialog).getByRole('button', { name: t('studio.level.retry') }));
    await within(dialog).findByText(t('studio.level.status.saved'));
    await waitFor(() => expect(row(dialog, 'effective')).toBe(t('studio.level.level.auto')));
  });

  // Main's commit can move (git reset --soft or --mixed) while the working copy stays as it was
  // saved. Nothing the page saw earlier is kept: the next read shows what the server says.
  it.each([
    // [started at, saved, then main reset to, saved level now, in effect now]
    ['guide', 'auto', 'guide', 'guide', 'guide'],
    ['auto', 'guide', 'auto', 'auto', 'guide'],
  ] as const)(
    'from %s, a save of %s then a reset of main to %s shows the server levels',
    async (start, saved, reset, committed, effective) => {
      const server = levelServer();
      server.working = start;
      server.committed = start;
      mount(server, 50);
      const dialog = await openSheet();
      fireEvent.click(
        within(dialog).getByRole('button', { name: t(`studio.level.level.${saved}`) }),
      );
      await within(dialog).findByText(t('studio.level.status.saved'));
      expect(row(dialog, 'effective')).toBe(t(`studio.level.level.${saved}`));
      server.reset(reset);
      await waitFor(() =>
        expect(row(dialog, 'committed')).toBe(t(`studio.level.level.${committed}`)),
      );
      expect(row(dialog, 'effective')).toBe(t(`studio.level.level.${effective}`));
      expect(within(dialog).queryByText(t('studio.level.status.saved'))).toBeNull();
      expect(within(dialog).getByText(t('studio.level.status.unsaved'))).toBeTruthy();
      // In effect is guide in both cases: the chip says so, the rail has no Autopilot door.
      expect(bar()).toContain(t('studio.frame.level.guide'));
      expect(bar()).not.toContain(t('studio.frame.level.auto'));
      expect(door()).toHaveLength(0);
      if (committed === 'guide') {
        // Nowhere Autopilot as a saved or in-effect level, though the file still says it.
        for (const kind of ['committed', 'effective'])
          expect(row(dialog, kind)).not.toBe(t('studio.level.level.auto'));
      }
    },
  );

  it('reads every saved and in-effect level as not confirmed from a server that does not report them', async () => {
    const server = levelServer({ fields: false });
    server.working = 'auto';
    mount(server);
    const open = await screen.findByRole('button', { name: barName });
    expect(open.textContent).toContain(t('studio.level.unknown'));
    expect(open.textContent).not.toContain(t('studio.frame.level.auto'));
    expect(door()).toHaveLength(0);
    fireEvent.click(open);
    fireEvent.click(screen.getByRole('button', { name: t('studio.level.menu.more') }));
    const dialog = screen.getByRole('dialog');
    // The file says Autopilot, but nothing confirms it: nothing is selected, nothing is pressed.
    for (const kind of ['proposed', 'committed', 'effective'])
      expect(row(dialog, kind)).toBe(t('studio.level.unknown'));
    expect(dialog.querySelectorAll('button[aria-pressed="true"]')).toHaveLength(0);
    expect(within(dialog).getByText(t('studio.level.status.unknown'))).toBeTruthy();
    // A save does not make a guess any better: the next read still reports nothing.
    fireEvent.click(within(dialog).getByRole('button', { name: t('studio.level.level.guide') }));
    await waitFor(() => expect(server.committed).toBe('guide'));
    await act(async () => {});
    expect(row(dialog, 'effective')).toBe(t('studio.level.unknown'));
    expect(within(dialog).queryByText(t('studio.level.status.saved'))).toBeNull();
  });

  it('keeps focus inside the sheet while a save is in flight, so Escape still closes it', async () => {
    const server = levelServer();
    const pending = deferred();
    const answer = server.calls.getMockImplementation() as Answer;
    server.calls.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/level') await pending.promise;
      return answer(path, init);
    });
    mount(server);
    const dialog = await openSheet();
    const auto = within(dialog).getByRole('button', { name: t('studio.level.level.auto') });
    auto.focus();
    fireEvent.click(auto);
    await within(dialog).findByText(t('studio.level.status.pending'));
    // Not `disabled` (a disabled button drops focus to the page): marked busy instead.
    expect(auto.hasAttribute('disabled')).toBe(false);
    expect(auto.getAttribute('aria-disabled')).toBe('true');
    // The pressed level still owns focus (the page body would not).
    expect(document.activeElement).toBe(auto);
    fireEvent.click(within(dialog).getByRole('button', { name: t('studio.level.level.lead') }));
    expect(server.calls.mock.calls.filter(([path]) => path === '/api/level')).toHaveLength(1);
    expect(document.activeElement).toBe(auto);
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => pending.resolve(undefined));
  });
});
