import { expect, it, vi } from 'vitest';
import type { StudioActions } from './actions.ts';
import { catchUpChange } from './catch-up.ts';

it('a conflict waits for the fixes chat to answer, so the pressed button stays busy until then', async () => {
  let answer!: (sent: boolean) => void;
  const sent = new Promise<boolean>((resolve) => {
    answer = resolve;
  });
  const onStep = vi.fn(() => sent);
  const actions = {
    catchUp: async () => ({ ok: false, reason: 'conflict' }),
  } as unknown as StudioActions;
  let done = false;
  const press = catchUpChange(actions, 'c1', ((key: string) => key) as never, onStep).then(
    (result) => {
      done = true;
      return result;
    },
  );
  await vi.waitFor(() => expect(onStep).toHaveBeenCalledTimes(1));
  expect(done).toBe(false);
  answer(true);
  expect(await press).toBe(true);
});
