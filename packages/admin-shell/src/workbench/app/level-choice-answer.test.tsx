import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { levelHarness } from './test/level-harness.tsx';
import { levelServer } from './test/level-server.ts';
import { settle } from './test/settle.ts';

// FU36 fixes 10 and 11: the last save's answer (its words, its lifecycle) and the Brief page's
// banner. The levels come only from reads; the answer is kept until the next save or until a
// successful read shows main moved on from it. The working copy and a failed read never end it;
// a failed read right after a refused save measures it from the last level read (N1, N3).
describe.each(['en', 'es'])('%s: the answer of the last level save', (locale) => {
  const { t, mount, openSheet, row, bar, barName } = levelHarness(locale);
  const press = (dialog: HTMLElement, level: string) =>
    fireEvent.click(within(dialog).getByRole('button', { name: t(`studio.level.level.${level}`) }));
  const goTo = (page: string) =>
    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(`^${t(`studio.frame.page.${page}`)}`) }),
    );
  const reason = (dialog: HTMLElement) => dialog.querySelector('[data-reason]')?.textContent;
  /** The top bar button's accessible name: its title, then what it shows. */
  const named = (cue: string) => t('studio.level.chip', { level: cue });
  const reads = (server: ReturnType<typeof levelServer>) =>
    server.calls.mock.calls.filter(([path]) => path === '/api/studio').length;
  /** A few more reads answered, so the page has seen what the server holds now. */
  const polls = async (server: ReturnType<typeof levelServer>, count = 3) => {
    const at = reads(server);
    await waitFor(() => expect(reads(server)).toBeGreaterThanOrEqual(at + count));
    await settle();
  };

  it('W: a refusal says why under the status and on the bar, with the sheet closed, and Retry keeps it', async () => {
    const server = levelServer();
    server.refuse = true;
    server.reason = 'probe-hook-refuses';
    mount(server, 50);
    const dialog = await openSheet();
    press(dialog, 'auto');
    await within(dialog).findByText(t('studio.level.status.refused'));
    expect(reason(dialog)).toContain('probe-hook-refuses');
    const cue = t('studio.level.bar.refused', { level: t('studio.frame.level.guide') });
    expect(bar()).toContain(cue);
    // The sheet closes: the bar still says the last save was refused.
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bar()).toContain(cue);
    const again = await openSheet();
    expect(reason(again)).toContain('probe-hook-refuses');
    // Retry is refused again with the same words; then it lands and the answer is gone.
    fireEvent.click(within(again).getByRole('button', { name: t('studio.level.retry') }));
    await within(again).findByText(t('studio.level.status.refused'));
    expect(reason(again)).toContain('probe-hook-refuses');
    server.refuse = false;
    fireEvent.click(within(again).getByRole('button', { name: t('studio.level.retry') }));
    await within(again).findByText(t('studio.level.status.saved'));
    expect(reason(again)).toBeUndefined();
    expect(bar()).not.toContain(cue);
  });

  it('W2: a refusal that lands after the sheet was closed mid-save still shows on the bar', async () => {
    const server = levelServer();
    server.refuse = true;
    server.reason = 'probe-hook-refuses';
    let release!: () => void;
    const answered = new Promise<void>((done) => {
      release = done;
    });
    const answer = server.calls.getMockImplementation() as (
      path: string,
      init?: RequestInit,
    ) => Promise<Response>;
    server.calls.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/level') await answered;
      return answer(path, init);
    });
    mount(server, 50);
    const dialog = await openSheet();
    press(dialog, 'auto');
    expect(within(dialog).getByText(t('studio.level.status.pending'))).toBeTruthy();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await settle(async () => release());
    const cue = t('studio.level.bar.refused', { level: t('studio.frame.level.guide') });
    await waitFor(() => expect(bar()).toContain(cue));
    // A screen reader hears it too: the button is named by its level and the cue.
    expect(screen.getByRole('button', { name: named(cue) })).toBeTruthy();
    expect(reason(await openSheet())).toContain('probe-hook-refuses');
  });

  it('W3: a refusal that carries no words shows only the generic sentence, and a refusal that does, its words', async () => {
    const server = levelServer();
    server.refuse = true;
    mount(server, 50);
    const dialog = await openSheet();
    press(dialog, 'auto');
    await within(dialog).findByText(t('studio.level.status.refused'));
    expect(reason(dialog)).toContain('Git or a product hook refused');
    const answer = server.calls.getMockImplementation() as (
      path: string,
      init?: RequestInit,
    ) => Promise<Response>;
    server.calls.mockImplementation(async (path: string, init?: RequestInit) =>
      path === '/api/level' ? Response.json({ ok: false }, { status: 409 }) : answer(path, init),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: t('studio.level.retry') }));
    await waitFor(() => expect(reason(dialog)).toBeUndefined());
    expect(within(dialog).getByText(t('studio.level.status.refused'))).toBeTruthy();
  });

  it.each([
    ['partial', true],
    ['refused', false],
  ] as const)(
    'Y: a %s answer holds through failed reads and returns with the reads',
    async (kind, partial) => {
      const server = levelServer();
      server.partial = partial;
      server.refuse = !partial;
      mount(server, 50);
      const dialog = await openSheet();
      press(dialog, 'auto');
      const status = t(`studio.level.status.${kind}`);
      // The server's words under the status, and the cue on the bar beside the level in effect
      // (Autopilot once the partial save committed it, You drive while the upgrade is refused).
      const cue = t(`studio.level.bar.${kind}`, {
        level: t(`studio.frame.level.${partial ? 'auto' : 'guide'}`),
      });
      const told = () => {
        expect(within(dialog).getByText(status)).toBeTruthy();
        expect(reason(dialog)).toContain(partial ? 'index' : 'Git or a product hook refused');
        expect(bar()).toContain(cue);
        expect(screen.getByRole('button', { name: named(cue) })).toBeTruthy();
      };
      await within(dialog).findByText(status);
      told();
      server.failRead = true;
      await polls(server);
      told();
      server.failRead = false;
      await waitFor(told);
      expect(within(dialog).queryByText(t('studio.level.status.saved'))).toBeNull();
      // A partial save still ends once main moves off it.
      if (partial) {
        server.reset('guide');
        await waitFor(() => expect(within(dialog).queryByText(status)).toBeNull());
        server.reset('auto');
        await settle();
        await new Promise((done) => setTimeout(done, 120));
        expect(within(dialog).queryByText(status)).toBeNull();
      }
    },
  );

  // FU36 fix 11, L: the working copy moves while main does not (git checkout -- plan/agents.md, or
  // another viewer's refused save leaves its draft). The answer is about main, so it stays, and
  // whether a read saw the draft first changes nothing.
  describe('the working copy moves, main does not', () => {
    const refusalHolds = (dialog: HTMLElement, pick: string, saved: string) => {
      expect(within(dialog).getByText(t('studio.level.status.refused'))).toBeTruthy();
      expect(within(dialog).queryByText(t('studio.level.status.saved'))).toBeNull();
      expect(row(dialog, 'proposed')).toBe(t(`studio.level.level.${pick}`));
      expect(row(dialog, 'committed')).toBe(t(`studio.level.level.${saved}`));
      expect(row(dialog, 'effective')).toBe(t(`studio.level.level.${saved}`));
      expect(reason(dialog)).toContain('probe-hook-refuses');
      expect(within(dialog).getByRole('button', { name: t('studio.level.retry') })).toBeTruthy();
      const cue = t('studio.level.bar.refused', { level: t(`studio.frame.level.${saved}`) });
      expect(screen.getByRole('button', { name: named(cue) })).toBeTruthy();
    };
    const refusing = (saved: 'auto' | 'guide') => {
      const server = levelServer();
      server.working = saved;
      server.committed = saved;
      server.refuse = true;
      server.reason = 'probe-hook-refuses';
      return server;
    };

    it.each([
      ['L1', 'auto', 'guide'],
      ['L2', 'guide', 'auto'],
    ] as const)(
      '%s: a refusal a read saw with its draft stays once the file is restored',
      async (_, saved, pick) => {
        const server = refusing(saved);
        mount(server, 50);
        const dialog = await openSheet();
        press(dialog, pick);
        await within(dialog).findByText(t('studio.level.status.refused'));
        // Reads see the draft the refused save left.
        await polls(server);
        expect(server.working).toBe(pick);
        server.working = saved;
        await polls(server);
        refusalHolds(dialog, pick, saved);
      },
    );

    it('L4: the same refusal stays when no read saw its draft', async () => {
      const server = refusing('auto');
      let release!: () => void;
      const held = new Promise<void>((done) => {
        release = done;
      });
      let hold = false;
      const answer = server.calls.getMockImplementation() as (
        path: string,
        init?: RequestInit,
      ) => Promise<Response>;
      server.calls.mockImplementation(async (path: string, init?: RequestInit) => {
        if (path === '/api/studio' && hold) await held;
        return answer(path, init);
      });
      mount(server, 50);
      const dialog = await openSheet();
      hold = true;
      press(dialog, 'guide');
      await waitFor(() => expect(server.working).toBe('guide'));
      // Restored before any read answers.
      server.working = 'auto';
      await settle(async () => release());
      await within(dialog).findByText(t('studio.level.status.refused'));
      await polls(server);
      refusalHolds(dialog, 'guide', 'auto');
    });

    it('L3: a partial save stays while main holds it, beside another viewer’s refused draft', async () => {
      const server = levelServer();
      server.partial = true;
      mount(server, 50);
      const dialog = await openSheet();
      press(dialog, 'auto');
      const status = t('studio.level.status.partial');
      await within(dialog).findByText(status);
      // Another viewer's save of Lead is refused: its draft stays, main still holds Autopilot.
      server.working = 'lead';
      await polls(server);
      expect(row(dialog, 'committed')).toBe(t('studio.level.level.auto'));
      expect(row(dialog, 'effective')).toBe(t('studio.level.level.lead'));
      expect(row(dialog, 'proposed')).toBe(t('studio.level.level.auto'));
      expect(within(dialog).getByText(status)).toBeTruthy();
      expect(reason(dialog)).toBe('index');
      // FU36 fix 12: the cue is about the last save, never "saved" beside a level main does not hold.
      const cue = {
        en: 'Lead · last save had a warning',
        es: 'Tú lideras · el último guardado tuvo una advertencia',
      }[locale];
      expect(cue).toBe(t('studio.level.bar.partial', { level: t('studio.frame.level.lead') }));
      expect(screen.getByRole('button', { name: named(cue as string) })).toBeTruthy();
      // Main then moves off the choice: the partial answer ends.
      server.reset('guide');
      await waitFor(() => expect(within(dialog).queryByText(status)).toBeNull());
      expect(reason(dialog)).toBeUndefined();
    });
  });

  // FU36 fix 12, N1: the reads fail from the refused save until just after another viewer commits
  // Review. The refusal is measured against main as the last successful read showed it, so it ends
  // exactly as it does when every read answers (N0).
  it('N1: a refusal ends once main moves on, though the reads after the save failed', async () => {
    const server = levelServer();
    server.refuse = true;
    server.reason = 'probe-hook-refuses';
    const answer = server.calls.getMockImplementation() as (
      path: string,
      init?: RequestInit,
    ) => Promise<Response>;
    server.calls.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/level') server.failRead = true;
      return answer(path, init);
    });
    mount(server, 50);
    const dialog = await openSheet();
    press(dialog, 'auto');
    await within(dialog).findByText(t('studio.level.status.refused'));
    await polls(server, 1);
    // Another viewer commits Review; one more read fails, then the reads return.
    server.working = 'review';
    server.reset('review');
    await polls(server, 1);
    server.failRead = false;
    await polls(server);
    await waitFor(() =>
      expect(within(dialog).queryByText(t('studio.level.status.refused'))).toBeNull(),
    );
    const saved = within(dialog).getByText(t('studio.level.status.saved'));
    // Another viewer's level is never called the viewer's own choice.
    expect(saved.textContent).not.toMatch(/your choice|tu elección/i);
    expect(reason(dialog)).toBeUndefined();
    expect(dialog.querySelector('[data-timing]')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: t('studio.level.retry') })).toBeNull();
    expect(row(dialog, 'committed')).toBe(t('studio.level.level.review'));
    expect(
      screen.getByRole('button', { name: named(t('studio.frame.level.review')) }),
    ).toBeTruthy();
  });

  // FU36 fix 13, N3: another viewer commits Review after this page's last successful read and
  // before its refused Autopilot; main never moves again. When the read right after the save fails
  // (N3a), the refusal is measured from the last level the page read (You drive), so the next read
  // ends it: the Autopilot draft stays selected, the status says it is not saved yet and pressing it
  // saves again; only the server's words and the bar's cue are gone. With no failed read (N3b) the
  // refusal stays. The page cannot tell N3a from N1, so this pins what it does.
  it.each([
    ['N3a', 'fails'],
    ['N3b', 'answers'],
  ] as const)(
    '%s: a commit just before a refused save, the read after the save %s',
    async (_, read) => {
      const failed = read === 'fails';
      const server = levelServer();
      server.reason = 'probe-hook-refuses';
      let release!: () => void;
      const held = new Promise<void>((done) => {
        release = done;
      });
      let hold = false;
      const answer = server.calls.getMockImplementation() as (
        path: string,
        init?: RequestInit,
      ) => Promise<Response>;
      server.calls.mockImplementation(async (path: string, init?: RequestInit) => {
        if (path === '/api/studio' && hold) await held;
        return answer(path, init);
      });
      mount(server, 50);
      const dialog = await openSheet();
      await polls(server);
      // This page's reads wait; another viewer commits Review; this page's Autopilot is refused.
      hold = true;
      server.working = 'review';
      server.reset('review');
      server.refuse = true;
      press(dialog, 'auto');
      await waitFor(() => expect(server.working).toBe('auto'));
      server.failRead = failed;
      hold = false;
      await settle(async () => release());
      await within(dialog).findByText(t('studio.level.status.refused'));
      // The refusal first shows beside the read made right after the save. When that read
      // fails, the levels held from before the save were dropped when it started: not confirmed.
      expect(row(dialog, 'committed')).toBe(
        t(failed ? 'studio.level.unknown' : 'studio.level.level.review'),
      );
      if (failed) {
        await polls(server, 1);
        server.failRead = false;
      }
      await polls(server);
      expect(row(dialog, 'proposed')).toBe(t('studio.level.level.auto'));
      expect(row(dialog, 'committed')).toBe(t('studio.level.level.review'));
      expect(row(dialog, 'effective')).toBe(t('studio.level.level.review'));
      if (!failed) {
        expect(within(dialog).getByText(t('studio.level.status.refused'))).toBeTruthy();
        expect(reason(dialog)).toContain('probe-hook-refuses');
        expect(within(dialog).getByRole('button', { name: t('studio.level.retry') })).toBeTruthy();
        const cue = t('studio.level.bar.refused', { level: t('studio.frame.level.review') });
        expect(screen.getByRole('button', { name: named(cue) })).toBeTruthy();
        return;
      }
      expect(within(dialog).queryByText(t('studio.level.status.refused'))).toBeNull();
      expect(within(dialog).getByText(t('studio.level.status.unsaved'))).toBeTruthy();
      expect(reason(dialog)).toBeUndefined();
      expect(within(dialog).queryByRole('button', { name: t('studio.level.retry') })).toBeNull();
      expect(
        screen.getByRole('button', { name: named(t('studio.frame.level.review')) }),
      ).toBeTruthy();
      // Pressing the selected Autopilot saves it again.
      const saves = server.calls.mock.calls.filter(([path]) => path === '/api/level').length;
      server.refuse = false;
      press(dialog, 'auto');
      await within(dialog).findByText(t('studio.level.status.saved'));
      expect(server.calls.mock.calls.filter(([path]) => path === '/api/level').length).toBe(
        saves + 1,
      );
      expect(row(dialog, 'committed')).toBe(t('studio.level.level.auto'));
    },
  );

  describe('the Brief banner', () => {
    const banner = () =>
      screen.queryByText(t('studio.loop.brief.onAuto'))?.textContent ??
      screen.queryByText(t('studio.loop.brief.answer'))?.textContent ??
      screen.queryByText(t('studio.loop.brief.onGuide'))?.textContent;
    const level = async (working: 'lead' | 'review' | 'auto', options = {}) => {
      const server = levelServer(options);
      server.working = working;
      server.committed = working;
      server.plan = true;
      mount(server, 50);
      await screen.findByRole('button', { name: barName });
      goTo('brief');
      return server;
    };

    it('at Autopilot names only the approvals that still wait for a person', async () => {
      await level('auto');
      await waitFor(() => expect(banner()).toBe(t('studio.loop.brief.onAuto')));
      // The agent approves Brand and Prototype at Autopilot, so the banner never says they wait.
      expect(banner()).not.toMatch(/six|seis|brand|marca|prototype|prototipo/i);
    });

    it.each(['lead', 'review'] as const)('at %s names no level and no approver', async (at) => {
      await level(at);
      await waitFor(() => expect(banner()).toBe(t('studio.loop.brief.answer')));
      expect(banner()).not.toMatch(/guide|guía|approv|aprob/i);
    });

    it.each([
      ['an older server', { fields: false }],
      ['a viewer without read:agents', { rights: ['comment', 'read:runs'] }],
    ] as const)('for %s says nothing about approvals', async (_, options) => {
      await level('auto', options);
      await waitFor(() => expect(banner()).toBe(t('studio.loop.brief.answer')));
      expect(banner()).not.toMatch(/approv|aprob/i);
    });

    it('treats a read with only one of the two level facts as not confirmed everywhere', async () => {
      const server = levelServer();
      server.working = 'auto';
      server.committed = 'auto';
      server.plan = true;
      const answer = server.calls.getMockImplementation() as (
        path: string,
        init?: RequestInit,
      ) => Promise<Response>;
      server.calls.mockImplementation(async (path: string, init?: RequestInit) => {
        const res = await answer(path, init);
        if (path !== '/api/studio') return res;
        const { committedLevel: _, ...state } = await res.json();
        return Response.json(state);
      });
      mount(server, 50);
      await screen.findByRole('button', { name: barName });
      goTo('brief');
      await waitFor(() => expect(banner()).toBe(t('studio.loop.brief.answer')));
      expect(screen.queryByText(t('studio.loop.brief.onAuto'))).toBeNull();
      goTo('prototype');
      expect(screen.queryByText(t('studio.level.agentSeal'))).toBeNull();
      expect(screen.queryAllByText(t('studio.level.sealUnknown')).length).toBeGreaterThan(0);
      goTo('brand');
      expect(screen.queryByText(t('studio.level.agentSeal'))).toBeNull();
    });
  });
});
