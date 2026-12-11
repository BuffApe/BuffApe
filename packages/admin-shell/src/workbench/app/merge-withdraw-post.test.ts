import { expect, it, vi } from 'vitest';
import { type Notice, studioPost } from './studio-post.ts';

it.each([
  [409, { ok: false, detail: 'There is no merge request to withdraw.' }],
  [200, { ok: true, detail: 'The merge request was withdrawn.' }],
])('shows a withdraw answer (%i) as its sentence, never as offline', async (status, body) => {
  const fetch = vi.fn(async () => Response.json(body, { status }));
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
  await post('/api/merge/withdraw', { change: 'C-001' });
  expect(setTrouble).not.toHaveBeenCalled();
  expect(notice).toMatchObject({ text: body.detail, merge: 'outcome' });
  expect(read).toHaveBeenCalled();
});
