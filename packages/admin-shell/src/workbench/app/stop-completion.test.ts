import { expect, it, vi } from 'vitest';
import { studioPost } from './studio-post.ts';

it.each(['response', 'rejection'] as const)(
  'ignores an aborted Stop %s without any completion update',
  async (completion) => {
    let finish!: (response: Response) => void;
    let reject!: (error: Error) => void;
    const fetch = vi.fn(
      () =>
        new Promise<Response>((resolve, fail) => {
          finish = resolve;
          reject = fail;
        }),
    );
    const read = vi.fn(async () => {});
    const detail = vi.fn();
    const trouble = vi.fn();
    const post = studioPost(
      fetch as typeof globalThis.fetch,
      {},
      read,
      detail,
      trouble,
      'Offline',
      'no answer yet',
    );
    const controller = new AbortController();
    const pending = post('/api/chats/brief/stop', {}, controller.signal);
    controller.abort();
    if (completion === 'response') finish(Response.json({ error: 'Too late' }, { status: 409 }));
    else reject(new Error('AbortError'));
    await pending;
    expect(detail).not.toHaveBeenCalled();
    expect(trouble).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    await post('/api/chats/brief/stop', {}, controller.signal);
    expect(fetch).toHaveBeenCalledOnce();
  },
);
