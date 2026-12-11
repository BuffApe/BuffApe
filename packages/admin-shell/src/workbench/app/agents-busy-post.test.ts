import { expect, it, vi } from 'vitest';
import { studioActions } from './actions.ts';
import { type Notice, studioPost } from './studio-post.ts';

const busy = 'Another save is running. Wait for it to finish.';

it('shows a busy agents answer as the server sentence, never as offline or saved', async () => {
  const fetch = vi.fn(async () => Response.json({ ok: false, error: busy }, { status: 409 }));
  const read = vi.fn(async () => {});
  let notice: Notice | undefined;
  const setDetail = vi.fn((update: (notice: Notice | undefined) => Notice | undefined) => {
    notice = update(notice);
  });
  const setTrouble = vi.fn();
  const post = studioPost(
    fetch as typeof globalThis.fetch,
    {},
    read,
    setDetail,
    setTrouble,
    'off',
    'no answer yet',
  );
  const answer = await post('/api/agents', { role: 'loop', agent: 'codex' });
  expect(setTrouble).not.toHaveBeenCalled();
  expect(notice).toMatchObject({ text: busy });
  expect(answer).toMatchObject({ ok: false });
  // setAgents reads the same answer as not saved.
  const actions = studioActions(async () => answer);
  expect(await actions.setAgents({ role: 'added', agent: 'amp', on: true })).toBe(false);
});
