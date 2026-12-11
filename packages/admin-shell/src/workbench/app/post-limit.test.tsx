import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { Button } from '../../components/Button.tsx';
import { type Notice, studioPost } from './studio-post.ts';

const OFFLINE = "The studio isn't answering. Is ape ui still running?";
const NO_ANSWER_YET =
  'No answer yet. The studio may still be working on it; this page shows what it has finished.';

/** A request the server never answers: it ends only when its signal aborts. */
function hung() {
  return vi.fn(
    (_path: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        );
      }),
  );
}

function Harness({ post }: { post: () => Promise<unknown> }) {
  return <Button onClick={() => post()}>Start the brief</Button>;
}

it('a hung POST gives its button back after the limit, says so, and reads first; a second press meanwhile sends nothing', async () => {
  const fetch = hung();
  const order: string[] = [];
  const read = vi.fn(async () => {
    order.push('read');
  });
  let notice: Notice | undefined;
  const setTrouble = vi.fn();
  const post = studioPost(
    fetch as unknown as typeof globalThis.fetch,
    {},
    read,
    (update) => {
      notice = update(notice);
    },
    setTrouble,
    OFFLINE,
    NO_ANSWER_YET,
    40,
  );
  function Page() {
    const [shown, setShown] = useState<string>();
    return (
      <>
        <Harness
          post={async () => {
            await post('/api/chats', { page: 'brief' });
            order.push('released');
            setShown(notice?.text);
          }}
        />
        {shown && <p role="status">{shown}</p>}
      </>
    );
  }
  render(<Page />);
  const button = screen.getByRole('button', { name: 'Start the brief' });
  fireEvent.click(button);
  expect(button.getAttribute('aria-busy')).toBe('true');
  fireEvent.click(button);
  expect(fetch).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(button.getAttribute('aria-busy')).toBeNull());
  // A merge or an install may still be at work: the page never says the studio is gone.
  expect(screen.getByRole('status').textContent).toBe(NO_ANSWER_YET);
  // The read that shows whatever reached the server comes before the button is given back.
  expect(order).toEqual(['read', 'released']);
  expect(setTrouble).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("a caller's own abort still ends quietly, with no notice and no read", async () => {
  const fetch = hung();
  const read = vi.fn(async () => undefined);
  const setDetail = vi.fn();
  const post = studioPost(
    fetch as unknown as typeof globalThis.fetch,
    {},
    read,
    setDetail,
    vi.fn(),
    OFFLINE,
    NO_ANSWER_YET,
    40,
  );
  const controller = new AbortController();
  const answer = post('/api/chats', {}, controller.signal);
  controller.abort();
  expect(await answer).toBeUndefined();
  expect(setDetail).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it('a request that fails on the network still says the studio is not answering', async () => {
  const fetch = vi.fn(async () => {
    throw new TypeError('Failed to fetch');
  });
  let notice: Notice | undefined;
  const setTrouble = vi.fn();
  const post = studioPost(
    fetch as unknown as typeof globalThis.fetch,
    {},
    vi.fn(async () => undefined),
    (update) => {
      notice = update(notice);
    },
    setTrouble,
    OFFLINE,
    NO_ANSWER_YET,
    40,
  );
  await post('/api/chats/brief/send', { text: 'Hello' });
  expect(notice).toEqual({ text: OFFLINE, chat: 'brief' });
  await post('/api/save', { step: 'plan' });
  expect(setTrouble).toHaveBeenCalledWith('offline');
});
