import { wsMessage } from '@buffcore/contracts';
import { createClient, type LiveSocket, uuidv7 } from '@buffcore/sdk';
import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { type Shell, ShellContext } from './context.ts';
import { type LiveSessionView, useLiveSession } from './live.ts';

const say = wsMessage('note.say', { text: z.string() });
const echo = wsMessage('note.echo', { text: z.string() });

type Frame = Record<string, unknown> & { t: string; seq: number };

/** A socket whose server the test plays (the platform's WebSocket, stubbed). */
class FakeSocket implements LiveSocket {
  static made: FakeSocket[] = [];
  onopen: LiveSocket['onopen'] = null;
  onmessage: LiveSocket['onmessage'] = null;
  onclose: LiveSocket['onclose'] = null;
  sent: Frame[] = [];
  closedWith: number | undefined;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    FakeSocket.made.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code?: number) {
    this.closedWith = code;
  }
}

const SID = uuidv7();
const from = (seq: number, t: string, fields: object = {}) => ({
  t,
  id: uuidv7(),
  seq,
  sid: SID,
  at: new Date().toISOString(),
  ...fields,
});
const fetch = vi.fn(
  async () => new Response(JSON.stringify({ wsTicket: 'fresh' }), { status: 200 }),
) as unknown as typeof globalThis.fetch;
const shell = { api: createClient({ baseUrl: 'http://api.test', fetch }) } as Shell;
const wrapper = ({ children }: { children: ReactNode }) => (
  <ShellContext.Provider value={shell}>{children}</ShellContext.Provider>
);
const start = async () => ({ sessionId: SID, wsTicket: 'first' });

/** Open the socket and welcome it, as the server would. */
function welcome(socket: FakeSocket, seq: number, lastClientSeq = 0) {
  act(() => socket.onopen?.({}));
  act(() => socket.onmessage?.({ data: JSON.stringify(from(seq, 'welcome', { lastClientSeq })) }));
}

beforeEach(() => {
  FakeSocket.made = [];
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.spyOn(Math, 'random').mockReturnValue(1); // the shortest backoff: 250 ms
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useLiveSession', () => {
  it('starts on mount, shows the state, delivers to the latest onMessage, and closes on unmount', async () => {
    const [first, second] = [vi.fn(), vi.fn()];
    const { result, rerender, unmount } = renderHook(
      ({ onMessage }) =>
        useLiveSession({ start, path: '/v1/test/live', receives: [echo], onMessage }),
      { wrapper, initialProps: { onMessage: first } },
    );
    expect(result.current.state).toBe('connecting');
    await waitFor(() => expect(FakeSocket.made).toHaveLength(1));
    const socket = FakeSocket.made[0] as FakeSocket;
    expect(socket.url).toBe('ws://api.test/v1/test/live?ticket=first');
    welcome(socket, 1);
    expect([result.current.state, result.current.sessionId]).toEqual(['open', SID]);

    rerender({ onMessage: second });
    act(() => socket.onmessage?.({ data: JSON.stringify(from(2, 'note.echo', { text: 'hi' })) }));
    expect(second).toHaveBeenCalledWith(expect.objectContaining({ t: 'note.echo', text: 'hi' }));
    expect(first).not.toHaveBeenCalled();
    act(() => result.current.send(say, { text: 'x' }));
    expect(socket.sent.at(-1)).toMatchObject({ t: 'note.say', seq: 1, text: 'x' });

    act(() => socket.onclose?.({ code: 1006 }));
    expect(result.current.state).toBe('reconnecting');
    await waitFor(() => expect(FakeSocket.made).toHaveLength(2));
    const again = FakeSocket.made[1] as FakeSocket;
    expect(again.url).toContain('ticket=fresh');
    welcome(again, 3, 1);
    expect(result.current.state).toBe('open');
    unmount();
    expect(again.closedWith).toBe(1000);
  });

  it('sends what a child sends as it mounts, first, once the socket is welcomed', async () => {
    function Child({ send }: Pick<LiveSessionView, 'send'>) {
      useEffect(() => send(say, { text: 'from a child' }), [send]);
      return null;
    }
    function Lesson() {
      const live = useLiveSession({ start, path: '/v1/test/live', receives: [echo] });
      return <Child send={live.send} />;
    }
    render(<Lesson />, { wrapper });
    await waitFor(() => expect(FakeSocket.made).toHaveLength(1));
    const socket = FakeSocket.made[0] as FakeSocket;
    welcome(socket, 1);
    expect(socket.sent.map((m) => [m.t, m.seq, m.text])).toEqual([
      ['hello', 1, undefined],
      ['note.say', 1, 'from a child'],
    ]);
  });

  it('keeps the outbox in the storage it is given, so a reloaded screen sends what waited', async () => {
    const at = new Date().toISOString();
    const waited = { t: 'note.say', id: uuidv7(), seq: 1, at, text: 'before the reload' };
    const outbox = { load: vi.fn(async () => [waited]), save: vi.fn() };
    renderHook(() => useLiveSession({ start, path: '/v1/test/live', receives: [echo], outbox }), {
      wrapper,
    });
    await waitFor(() => expect(FakeSocket.made).toHaveLength(1));
    const socket = FakeSocket.made[0] as FakeSocket;
    welcome(socket, 1);
    expect(outbox.load).toHaveBeenCalledWith(SID);
    expect(socket.sent.map((m) => [m.t, m.seq, m.text])).toEqual([
      ['hello', 1, undefined],
      ['note.say', 1, 'before the reload'],
    ]);
  });
});
