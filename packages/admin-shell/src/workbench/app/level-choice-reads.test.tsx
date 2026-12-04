import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { levelHarness } from './test/level-harness.tsx';
import { levelServer } from './test/level-server.ts';
import { settle } from './test/settle.ts';

// What the level surfaces say when a read reports unknown, after a partial save, for a viewer who
// may not read the agents' file, and on the Brief page.
describe.each(['en', 'es'])('%s: levels the page cannot confirm', (locale) => {
  const { t, mount, openSheet, row, bar, barName, door, seals } = levelHarness(locale);
  const press = (dialog: HTMLElement, level: string) =>
    fireEvent.click(within(dialog).getByRole('button', { name: t(`studio.level.level.${level}`) }));
  const goTo = (page: string) =>
    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(`^${t(`studio.frame.page.${page}`)}`) }),
    );
  const refusal = 'Git or a product hook refused the save. Nothing was committed.';
  const unknownSeals = [t('studio.level.sealUnknown'), t('studio.level.sealUnknown')];

  it('V3: a real unknown answer drops the saved and in-effect levels everywhere', async () => {
    const server = levelServer();
    server.plan = true;
    mount(server, 50);
    const dialog = await openSheet();
    press(dialog, 'auto');
    await within(dialog).findByText(t('studio.level.status.saved'));
    expect(row(dialog, 'effective')).toBe(t('studio.level.level.auto'));
    goTo('brief');
    expect(screen.queryByText(t('studio.loop.brief.onAuto'))).toBeTruthy();
    // The rail's seals (folded to icons on the Prototype) show Autopilot's door.
    expect(door().length).toBeGreaterThan(0);
    goTo('prototype');
    expect(screen.queryAllByText(t('studio.level.agentSeal')).length).toBeGreaterThan(2);
    // The server answers without level facts.
    server.fields = false;
    server.reset('guide');
    await waitFor(() => expect(row(dialog, 'committed')).toBe(t('studio.level.unknown')));
    expect(row(dialog, 'effective')).toBe(t('studio.level.unknown'));
    expect(within(dialog).getByText(t('studio.level.status.unknown'))).toBeTruthy();
    expect(within(dialog).queryByText(t('studio.level.status.saved'))).toBeNull();
    expect(seals(dialog)).toEqual(unknownSeals);
    expect(within(dialog).queryByText(t('studio.level.agentSeal'))).toBeNull();
    // Nothing is read, so nothing is selected either: the bar and the Selected row say so.
    expect(bar()).toContain(t('studio.level.unknown'));
    expect(bar()).not.toContain(t('studio.frame.level.auto'));
    expect(row(dialog, 'proposed')).toBe(t('studio.level.unknown'));
    expect(dialog.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
    // The pages say so too: no agent seal on Prototype or Brand, no Autopilot wording on Brief.
    expect(screen.queryByText(t('studio.level.agentSeal'))).toBeNull();
    expect(screen.queryAllByText(t('studio.level.sealUnknown')).length).toBeGreaterThan(2);
    goTo('brand');
    expect(screen.queryByText(t('studio.level.agentSeal'))).toBeNull();
    goTo('brief');
    expect(screen.queryByText(t('studio.loop.brief.onAuto'))).toBeNull();
    expect(door()).toHaveLength(0);
    // A read that works again shows the server's levels.
    server.fields = true;
    await waitFor(() => expect(row(dialog, 'committed')).toBe(t('studio.level.level.guide')));
    expect(row(dialog, 'effective')).toBe(t('studio.level.level.guide'));
  });

  it('C1: before the first read answers, no level is shown at all', async () => {
    const server = levelServer();
    server.working = 'auto';
    server.committed = 'auto';
    let release!: () => void;
    server.stall = new Promise<void>((done) => {
      release = done;
    });
    mount(server);
    await settle();
    expect(screen.queryByRole('button', { name: barName })).toBeNull();
    expect(door()).toHaveLength(0);
    await settle(async () => release());
    const dialog = await openSheet();
    expect(row(dialog, 'effective')).toBe(t('studio.level.level.auto'));
  });

  it('C3: a refused downgrade reads the saved level the server still has, and the downgrade line', async () => {
    const server = levelServer();
    server.working = 'auto';
    server.committed = 'auto';
    mount(server, 50);
    const dialog = await openSheet();
    server.refuse = true;
    press(dialog, 'guide');
    await within(dialog).findByText(t('studio.level.status.refused'));
    await waitFor(() => expect(row(dialog, 'effective')).toBe(t('studio.level.level.guide')));
    expect(row(dialog, 'committed')).toBe(t('studio.level.level.auto'));
    expect(within(dialog).getByText(t('studio.level.downgrade'))).toBeTruthy();
    expect(within(dialog).queryByText(t('studio.level.upgrade'))).toBeNull();
  });

  it('F5: a read that was stalled before a save cannot take the levels back when it lands', async () => {
    const server = levelServer();
    mount(server, 50);
    const dialog = await openSheet();
    let release!: () => void;
    server.stall = new Promise<void>((done) => {
      release = done;
    });
    // The next poll asks now and answers after the save, with the levels from before it.
    await waitFor(() => expect(server.stall).toBeNull());
    const reads = server.calls.mock.calls.filter(([path]) => path === '/api/studio').length;
    press(dialog, 'auto');
    await waitFor(() => expect(server.committed).toBe('auto'));
    // The post-save refresh waits for the old read, then asks again with the new facts.
    expect(server.calls.mock.calls.filter(([path]) => path === '/api/studio')).toHaveLength(reads);
    await settle(async () => release());
    await within(dialog).findByText(t('studio.level.status.saved'));
    expect(row(dialog, 'effective')).toBe(t('studio.level.level.auto'));
    await settle();
    expect(row(dialog, 'committed')).toBe(t('studio.level.level.auto'));
    expect(row(dialog, 'effective')).toBe(t('studio.level.level.auto'));
    expect(within(dialog).getByText(t('studio.level.status.saved'))).toBeTruthy();
  });

  it('H4: slow reads that still answer never drop a confirmed level to not confirmed', async () => {
    const server = levelServer();
    mount(server, 50);
    const dialog = await openSheet();
    press(dialog, 'auto');
    await within(dialog).findByText(t('studio.level.status.saved'));
    server.delay = 150;
    const seen = new Set<string | null | undefined>();
    for (let i = 0; i < 20; i++) {
      await settle(async () => new Promise((done) => setTimeout(done, 40)));
      seen.add(row(dialog, 'effective'));
    }
    expect([...seen]).toEqual([t('studio.level.level.auto')]);
    expect(within(dialog).getByText(t('studio.level.status.saved'))).toBeTruthy();
  });

  it('P: a partial save is told only while main still holds the choice', async () => {
    const server = levelServer();
    server.partial = true;
    mount(server, 50);
    const dialog = await openSheet();
    press(dialog, 'auto');
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toBe(t('studio.level.status.partial'));
    await waitFor(() => expect(row(dialog, 'committed')).toBe(t('studio.level.level.auto')));
    expect(within(dialog).getByRole('alert').textContent).toBe(t('studio.level.status.partial'));
    // Main moves off the choice (reset --soft): the file is Autopilot, main says You drive.
    server.reset('guide');
    await waitFor(() => expect(row(dialog, 'committed')).toBe(t('studio.level.level.guide')));
    expect(row(dialog, 'effective')).toBe(t('studio.level.level.guide'));
    expect(within(dialog).queryByText(t('studio.level.status.partial'))).toBeNull();
    expect(within(dialog).queryByText(t('studio.level.status.saved'))).toBeNull();
    expect(within(dialog).getByText(t('studio.level.status.unsaved'))).toBeTruthy();
    // Another person then commits the same level cleanly: the old partial answer does not return.
    server.partial = false;
    server.reset('auto');
    await waitFor(() => expect(row(dialog, 'committed')).toBe(t('studio.level.level.auto')));
    expect(within(dialog).queryByText(t('studio.level.status.partial'))).toBeNull();
    expect(within(dialog).getByText(t('studio.level.status.saved'))).toBeTruthy();
  });

  it('a refusal ends once the saved level is the choice, with no retry left', async () => {
    const server = levelServer();
    server.refuse = true;
    mount(server, 50);
    const dialog = await openSheet();
    press(dialog, 'auto');
    await within(dialog).findByText(t('studio.level.status.refused'));
    // Another person commits the same level.
    server.refuse = false;
    server.committed = 'auto';
    await waitFor(() => expect(row(dialog, 'committed')).toBe(t('studio.level.level.auto')));
    expect(within(dialog).queryByText(t('studio.level.status.refused'))).toBeNull();
    expect(within(dialog).queryByRole('button', { name: t('studio.level.retry') })).toBeNull();
    expect(within(dialog).getByText(t('studio.level.status.saved'))).toBeTruthy();
    // The level sheet tells the refusal; no page-wide sentence stays beside "saved".
    expect(screen.queryByText(refusal)).toBeNull();
    // Main is then reset: the old refusal is gone for good, the choice is not saved yet.
    server.reset('guide');
    await waitFor(() => expect(row(dialog, 'committed')).toBe(t('studio.level.level.guide')));
    expect(within(dialog).queryByText(t('studio.level.status.refused'))).toBeNull();
    expect(within(dialog).queryByRole('button', { name: t('studio.level.retry') })).toBeNull();
    expect(within(dialog).getByText(t('studio.level.status.unsaved'))).toBeTruthy();
    expect(screen.queryByText(refusal)).toBeNull();
  });

  it('a refused save puts no page-wide sentence on the page, only the sheet tells it, once', async () => {
    const server = levelServer();
    server.refuse = true;
    mount(server, 50);
    const dialog = await openSheet();
    press(dialog, 'auto');
    await within(dialog).findByText(t('studio.level.status.refused'));
    await settle();
    expect(within(dialog).getAllByText(refusal)).toHaveLength(1);
    expect(screen.getAllByText(refusal)).toHaveLength(1);
  });

  it('R: Retry keeps focus in the sheet, so Escape still closes it', async () => {
    const server = levelServer();
    server.refuse = true;
    mount(server);
    const dialog = await openSheet();
    press(dialog, 'auto');
    const retry = await within(dialog).findByRole('button', { name: t('studio.level.retry') });
    server.refuse = false;
    retry.focus();
    fireEvent.click(retry);
    // The Retry button leaves while its save runs: focus is on a button that stays in the sheet.
    const focus = document.activeElement as HTMLElement;
    expect(focus).not.toBe(document.body);
    expect(dialog.contains(focus)).toBe(true);
    expect(focus.getAttribute('aria-pressed')).toBe('true');
    await within(dialog).findByText(t('studio.level.status.saved'));
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([false, true])(
    'V1: a viewer without read:agents sees no selection and no claim of a working copy (file leaked: %s)',
    async (leak) => {
      const server = levelServer({ rights: ['comment', 'read:runs', 'read:chats'] });
      server.working = 'auto';
      server.committed = 'auto';
      server.leak = leak;
      mount(server);
      const open = await screen.findByRole('button', { name: barName });
      expect(open.textContent).toContain(t('studio.level.unknown'));
      expect(open.textContent).not.toContain(t('studio.frame.level.guide'));
      expect(open.textContent).not.toContain(t('studio.frame.level.auto'));
      fireEvent.click(open);
      const dialog = screen.getByRole('dialog');
      for (const kind of ['proposed', 'committed', 'effective'])
        expect(row(dialog, kind)).toBe(t('studio.level.unknown'));
      expect(dialog.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
      expect(within(dialog).getByText(t('studio.level.status.unknown'))).toBeTruthy();
      expect(t('studio.level.status.unknown')).not.toMatch(/working|trabajo/i);
      expect(seals(dialog)).toEqual(unknownSeals);
    },
  );

  describe('the Brief page', () => {
    const onAuto = () => screen.queryByText(t('studio.loop.brief.onAuto'));
    const onGuide = () => screen.queryByText(t('studio.loop.brief.onGuide'));
    // What the page says when it can name no level: nothing about approvals.
    const unknown = () => screen.queryByText(t('studio.loop.brief.answer'));
    it.each([
      ['a viewer without read:agents', { rights: ['comment', 'read:runs', 'read:chats'] }, false],
      ['an older server', { fields: false }, false],
      ['a real unknown answer after Autopilot', {}, true],
    ] as const)('names no level for %s, not even Autopilot', async (_, options, losesLevel) => {
      const server = levelServer(options as Parameters<typeof levelServer>[0]);
      server.plan = true;
      server.working = 'auto';
      server.committed = 'auto';
      mount(server, 50);
      await screen.findByRole('button', { name: barName });
      goTo('brief');
      if (losesLevel) {
        await waitFor(() => expect(onAuto()).toBeTruthy());
        expect(unknown()).toBeNull();
        server.fields = false;
      }
      await waitFor(() => expect(unknown()).toBeTruthy());
      expect(onGuide()).toBeNull();
      expect(onAuto()).toBeNull();
    });

    it('says Autopilot only while the server says it is in effect, through a reset of main', async () => {
      const server = levelServer();
      server.working = 'auto';
      server.committed = 'auto';
      server.plan = true;
      mount(server, 50);
      await screen.findByRole('button', { name: barName });
      goTo('brief');
      await waitFor(() => expect(onAuto()).toBeTruthy());
      // reset --soft: the file still says Autopilot, main says You drive.
      server.reset('guide');
      await waitFor(() => expect(onAuto()).toBeNull());
      server.reset('auto');
      await waitFor(() => expect(onAuto()).toBeTruthy());
    });

    it('does not say Autopilot from an older server, or from a refused upgrade', async () => {
      const older = levelServer({ fields: false });
      older.working = 'auto';
      older.plan = true;
      const { unmount } = mount(older);
      await screen.findByRole('button', { name: barName });
      goTo('brief');
      expect(
        screen.getAllByText(t('studio.loop.brief.questions', { agent: 'Claude Code' })),
      ).toBeTruthy();
      expect(onAuto()).toBeNull();
      unmount();
      const refused = levelServer();
      refused.plan = true;
      refused.refuse = true;
      mount(refused, 50);
      const dialog = await openSheet();
      goTo('brief');
      press(dialog, 'auto');
      await within(dialog).findByText(t('studio.level.status.refused'));
      await settle();
      expect(refused.working).toBe('auto');
      expect(onAuto()).toBeNull();
    });
  });
});
