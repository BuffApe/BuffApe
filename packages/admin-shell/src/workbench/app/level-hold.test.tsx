import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { levelHarness } from './test/level-harness.tsx';
import { levelServer } from './test/level-server.ts';

// The level sheet and its pill hold what the last read said while the page sets a read aside (a
// save of Never ask, a return to the page); only a read that really failed shows "not confirmed".
describe('the levels the page holds while it checks', () => {
  const { t, mount, openSheet, row, bar, barName } = levelHarness('en');
  const auto = t('studio.level.level.auto');
  const never = t('studio.level.neverAsk.label');
  afterEach(() => {
    act(() => window.dispatchEvent(new Event('focus')));
  });

  /** Every moment the sheet showed no selected level, no Never ask switch, or "not confirmed". */
  function gaps(dialog: HTMLElement, on: string) {
    const seen: string[] = [];
    const look = () => {
      const toggle = dialog.querySelector('[role="switch"]');
      if (!dialog.querySelector('[aria-pressed="true"]')) seen.push('no level');
      if (!toggle) seen.push('no switch');
      else if (toggle.getAttribute('aria-checked') !== on) seen.push('switch flipped');
      if (within(dialog).queryByText(t('studio.level.status.unknown'))) seen.push('unknown');
    };
    const watch = new MutationObserver(look);
    watch.observe(dialog, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    return { seen, stop: () => watch.disconnect() };
  }

  it('toggling Never ask keeps Autopilot selected and the switch in place throughout', async () => {
    const server = levelServer();
    server.working = 'auto';
    server.committed = 'auto';
    mount(server, 40);
    const dialog = await openSheet();
    await waitFor(() => expect(row(dialog, 'proposed')).toBe(auto));
    let answer: () => void = () => {};
    server.saving = new Promise((resolve) => (answer = resolve));
    server.delay = 150;
    const toggle = within(dialog).getByRole('switch', { name: never });
    act(() => toggle.focus());
    fireEvent.click(toggle);
    const watch = gaps(dialog, 'true');
    // The switch keeps the press while the save is out, and after it is answered.
    expect(within(dialog).getByRole('switch', { name: never }).getAttribute('aria-checked')).toBe(
      'true',
    );
    await act(async () => answer());
    await waitFor(() => expect(server.neverAsk).toBe(true));
    // Reads that began after the save was answered hold Never ask: the switch is still on once a
    // second one is answered, so the first is drawn.
    const before = server.served;
    await waitFor(() => expect(server.served).toBeGreaterThan(before + 1), { timeout: 3000 });
    expect(within(dialog).getByRole('switch', { name: never }).getAttribute('aria-checked')).toBe(
      'true',
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 200)));
    watch.stop();
    expect(watch.seen).toEqual([]);
    expect(row(dialog, 'proposed')).toBe(auto);
    expect(within(dialog).getByText(t('studio.level.status.saved'))).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByRole('switch', { name: never }));
  });

  it('a return to the page keeps the chip and the sheet as they were', async () => {
    const server = levelServer();
    mount(server, 60_000);
    const dialog = await openSheet();
    await waitFor(() => expect(row(dialog, 'committed')).toBe(t('studio.level.level.guide')));
    const chip = bar();
    server.delay = 150;
    act(() => window.dispatchEvent(new Event('blur')));
    act(() => window.dispatchEvent(new Event('focus')));
    // While the read after the return is out, the sheet and the chip say what they said.
    expect(bar()).toBe(chip);
    expect(row(dialog, 'committed')).toBe(t('studio.level.level.guide'));
    expect(row(dialog, 'proposed')).toBe(t('studio.level.level.guide'));
    expect(within(dialog).queryByText(t('studio.level.status.unknown'))).toBeNull();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));
    expect(bar()).toBe(chip);
  });

  it('a read that really fails after a return still says the levels are not confirmed', async () => {
    const server = levelServer();
    mount(server, 40);
    const dialog = await openSheet();
    await waitFor(() => expect(row(dialog, 'committed')).toBe(t('studio.level.level.guide')));
    server.failRead = true;
    act(() => window.dispatchEvent(new Event('blur')));
    act(() => window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(row(dialog, 'committed')).toBe(t('studio.level.unknown')));
    expect(row(dialog, 'proposed')).toBe(t('studio.level.unknown'));
    expect(bar()).toContain(t('studio.level.unknown'));
    // The pill's menu says so in plain words, with a way to read again, and marks nothing on.
    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: barName }));
    const menu = screen.getByRole('dialog', { name: t('studio.level.choices') });
    expect(within(menu).getByText(t('studio.level.menu.unread'))).toBeTruthy();
    expect(within(menu).getByRole('button', { name: t('studio.level.menu.reload') })).toBeTruthy();
    expect(within(menu).queryByText(t('studio.level.menu.now'))).toBeNull();
    expect(menu.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
  });

  it('Never ask saves like a level: Saving… with the switch held, then each press lands in turn', async () => {
    const server = levelServer();
    server.working = 'auto';
    server.committed = 'auto';
    mount(server, 40);
    const dialog = await openSheet();
    await waitFor(() => expect(row(dialog, 'proposed')).toBe(auto));
    const toggle = () => within(dialog).getByRole('switch', { name: never });
    let answer: () => void = () => {};
    server.saving = new Promise((resolve) => (answer = resolve));
    fireEvent.click(toggle());
    expect(within(dialog).getByText(t('studio.level.status.pending'))).toBeTruthy();
    expect(within(dialog).queryByText(t('studio.level.status.saved'))).toBeNull();
    expect(toggle().getAttribute('aria-disabled')).toBe('true');
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    // A second press while the first saves is not taken: the switch says it is busy.
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    await act(async () => answer());
    await waitFor(() =>
      expect(within(dialog).getByText(t('studio.level.status.saved'))).toBeTruthy(),
    );
    expect(server.neverAsk).toBe(true);
    expect(toggle().getAttribute('aria-disabled')).toBeNull();
    // Pressed again once the first is saved, it lands too.
    fireEvent.click(toggle());
    await waitFor(() => expect(server.neverAsk).toBe(false));
    await waitFor(() =>
      expect(within(dialog).getByText(t('studio.level.status.saved'))).toBeTruthy(),
    );
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect(server.calls.mock.calls.filter(([path]) => path === '/api/level')).toHaveLength(2);
  });

  it('a press saves the level in effect, never an unsaved Autopilot in the working copy', async () => {
    const server = levelServer();
    // A turn wrote Autopilot into the working copy; main still says You drive.
    server.working = 'auto';
    server.committed = 'guide';
    server.neverAsk = true;
    mount(server, 40);
    const dialog = await openSheet();
    await waitFor(() => expect(row(dialog, 'proposed')).toBe(auto));
    const toggle = () => within(dialog).getByRole('switch', { name: never });
    await waitFor(() => expect(toggle().getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(toggle());
    await waitFor(() => expect(server.neverAsk).toBe(false));
    const sent = server.calls.mock.calls
      .filter(([path]) => path === '/api/level')
      .map(([, init]) => JSON.parse(String(init?.body)));
    expect(sent).toEqual([{ level: 'guide', neverAsk: false }]);
    expect(server.committed).toBe('guide');
  });

  it('below Autopilot the switch is there, and its press saves the level shown, not Autopilot', async () => {
    const guide = t('studio.level.level.guide');
    const server = levelServer();
    server.working = 'guide';
    server.committed = 'guide';
    server.neverAsk = true;
    mount(server, 40);
    const dialog = await openSheet();
    await waitFor(() => expect(row(dialog, 'proposed')).toBe(guide));
    const toggle = () => within(dialog).getByRole('switch', { name: never });
    await waitFor(() => expect(toggle().getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(toggle());
    await waitFor(() => expect(server.neverAsk).toBe(false));
    await waitFor(() =>
      expect(within(dialog).getByText(t('studio.level.status.saved'))).toBeTruthy(),
    );
    const sent = server.calls.mock.calls
      .filter(([path]) => path === '/api/level')
      .map(([, init]) => JSON.parse(String(init?.body)));
    expect(sent).toEqual([{ level: 'guide', neverAsk: false }]);
    expect(server.committed).toBe('guide');
    expect(row(dialog, 'proposed')).toBe(guide);
    expect(toggle().getAttribute('aria-checked')).toBe('false');
  });

  it('a save refused as busy says so and keeps the switch where main holds it, never “Saved”', async () => {
    const server = levelServer();
    server.working = 'auto';
    server.committed = 'auto';
    mount(server, 40);
    const dialog = await openSheet();
    await waitFor(() => expect(row(dialog, 'proposed')).toBe(auto));
    server.busy = true;
    fireEvent.click(within(dialog).getByRole('switch', { name: never }));
    expect(
      await within(dialog).findByText('Another save is running. Wait for it to finish.'),
    ).toBeTruthy();
    expect(within(dialog).getByText(t('studio.level.status.refused'))).toBeTruthy();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 120)));
    expect(within(dialog).queryByText(t('studio.level.status.saved'))).toBeNull();
    const toggle = within(dialog).getByRole('switch', { name: never });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(server.neverAsk).toBe(false);
    // Retry saves the same press once the other save is done.
    server.busy = false;
    fireEvent.click(within(dialog).getByRole('button', { name: t('studio.level.retry') }));
    await waitFor(() => expect(server.neverAsk).toBe(true));
    await waitFor(() =>
      expect(within(dialog).getByText(t('studio.level.status.saved'))).toBeTruthy(),
    );
  });
});
