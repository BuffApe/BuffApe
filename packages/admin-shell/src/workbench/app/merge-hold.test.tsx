import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopApi, loopFacts } from './test/loop-fixture.tsx';
import { MergeHold } from './WorkMerge.tsx';

const toggle = () => screen.getByRole('switch', { name: 'Hold Autopilot merges' });
const checked = () => toggle().getAttribute('aria-checked');
const view = (held: boolean, save: () => Promise<unknown>) => (
  <LoopLocale>
    <MergeHold held={held} save={save} />
  </LoopLocale>
);

it('takes the answer as soon as the POST answers, and an older poll cannot flip it back', async () => {
  const save = vi.fn(async () => ({ held: true }));
  const { rerender } = render(view(false, save));
  expect(checked()).toBe('false');
  fireEvent.click(toggle());
  await waitFor(() => expect(checked()).toBe('true'));
  expect(save).toHaveBeenCalledWith(true);
  // A poll that began before the answer arrives with the old value.
  rerender(view(false, save));
  expect(checked()).toBe('true');
  // A newer poll agrees.
  rerender(view(true, save));
  expect(checked()).toBe('true');
  // A later change the poll reports is followed.
  rerender(view(false, save));
  expect(checked()).toBe('false');
});

it('stays as it was and says so when the POST fails', async () => {
  const save = vi.fn(async () => undefined);
  render(view(false, save));
  fireEvent.click(toggle());
  expect((await screen.findByRole('alert')).textContent).toBe(
    'The hold could not be saved. It stays as it was.',
  );
  expect(checked()).toBe('false');
  save.mockResolvedValueOnce({ held: true } as never);
  fireEvent.click(toggle());
  await waitFor(() => expect(checked()).toBe('true'));
  expect(screen.queryByRole('alert')).toBeNull();
});

it('follows the answer in the studio with no reload and no poll', async () => {
  const state = loopFacts();
  if (!state.work) throw new Error('Missing work fixture');
  state.work.autopilotMergeHeld = false;
  state.effectiveLevel = state.committedLevel = 'auto';
  state.viewer = { name: 'Owner', role: 'owner', own: true, rights: 'all' };
  const api = loopApi(state);
  // The studio keeps saying "not held": the read that follows the POST is older than the answer.
  const fetch = vi.fn(async (url: string, init?: RequestInit) =>
    url === '/api/merge/hold' ? Response.json({ held: true }) : api.fetch(url, init),
  );
  window.history.replaceState(null, '', '#/work');
  render(
    <LoopLocale>
      <StudioApp
        token="test"
        fetch={fetch as typeof globalThis.fetch}
        every={100000}
        dark={false}
        onDark={() => {}}
      />
    </LoopLocale>,
  );
  const hold = await screen.findByRole('switch', { name: 'Hold Autopilot merges' });
  expect(hold.getAttribute('aria-checked')).toBe('false');
  fireEvent.click(hold);
  await waitFor(() => expect(hold.getAttribute('aria-checked')).toBe('true'));
});

it('judges the answer against the poll at answer time: a poll before it, then a later release, shows the release', async () => {
  const answer = Promise.withResolvers<{ held: boolean }>();
  const save = vi.fn(() => answer.promise);
  const { rerender } = render(view(false, save));
  fireEvent.click(toggle());
  // The studio's read after the POST lands before the POST answers: held already true.
  rerender(view(true, save));
  answer.resolve({ held: true });
  await waitFor(() => expect(toggle().hasAttribute('disabled')).toBe(false));
  expect(checked()).toBe('true');
  // Someone else releases the hold: the switch follows the poll, not the old answer.
  rerender(view(false, save));
  expect(checked()).toBe('false');
});
