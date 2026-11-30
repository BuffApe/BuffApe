import { wsMessage } from '@buffcore/contracts';
import { BEAT, CLOSE_CODES } from '@buffcore/contracts/realtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createClient, uuidv7 } from './client.ts';
import { reconnectDelay, startLiveSession } from './realtime.ts';
import type { LiveSessionOptions, LiveSocket, LiveState } from './realtime-types.ts';

const say = wsMessage('note.say', { text: z.string().max(200) });
const echo = wsMessage('note.echo', { text: z.string() });

type Frame = Record<string, unknown> & { t: string; id: string; seq: number };

/** A socket whose server the test plays: it opens, pushes frames and drops when told. */
class FakeSocket implements LiveSocket {
  static made: FakeSocket[] = [];
  onopen: LiveSocket['onopen'] = null;
  onmessage: LiveSocket['onmessage'] = null;
  onclose: LiveSocket['onclose'] = null;
  sent: Frame[] = [];
  closed = false;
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
    this.closed = true;
    this.closedWith = code;
  }
  open() {
    this.onopen?.({});
  }
  push(frame: unknown) {
    this.onmessage?.({ data: typeof frame === 'string' ? frame : JSON.stringify(frame) });
  }
  drop(code: number) {
    this.onclose?.({ code });
  }
}

const SID = uuidv7();
/** A server message at `seq`. */
const from = (seq: number, t: string, fields: object = {}) => ({
  t,
  id: uuidv7(),
  seq,
  sid: SID,
  at: new Date().toISOString(),
  ...fields,
});
const welcome = (seq: number, lastClientSeq: number) => from(seq, 'welcome', { lastClientSeq });
const latest = () => FakeSocket.made.at(-1) as FakeSocket;
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

/** The ticket route's answers, in turn: a status and body, or a network failure. */
let renewals: (number | Error)[];
const fetch = vi.fn(async () => {
  const next = renewals.shift() ?? 200;
  if (next instanceof Error) throw next;
  const body =
    next === 200 ? { wsTicket: `t${fetch.mock.calls.length}` } : { code: `http_${next}` };
  return { ok: next < 400, status: next, text: async () => JSON.stringify(body) } as Response;
});
const api = createClient({ baseUrl: 'http://api.test', fetch });

function begin(options: Partial<LiveSessionOptions<[typeof echo]>> = {}) {
  const states: LiveState[] = [];
  const inbox: Frame[] = [];
  const live = startLiveSession({
    api,
    start: async () => ({ sessionId: SID, wsTicket: 't0' }),
    path: '/v1/test/live',
    receives: [echo],
    onMessage: (message) => inbox.push(message as Frame),
    onState: (state) => states.push(state),
    WebSocket: FakeSocket,
    ...options,
  });
  return { live, states, inbox };
}

/** Start, open and welcome: an open session. */
async function opened(options: Partial<LiveSessionOptions<[typeof echo]>> = {}) {
  const started = begin(options);
  await tick();
  latest().open();
  latest().push(welcome(1, 0));
  return started;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(Math, 'random').mockReturnValue(0); // the whole backoff, so the timing is exact
  FakeSocket.made = [];
  renewals = [];
  fetch.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('startLiveSession', () => {
  it("opens the socket with the start's ticket and says hello first", async () => {
    const { live, states } = begin();
    expect(live.state).toBe('connecting');
    await tick();
    expect(latest().url).toBe('ws://api.test/v1/test/live?ticket=t0');
    latest().open();
    expect(latest().sent).toEqual([
      expect.objectContaining({ t: 'hello', seq: 1, sid: SID, lastServerSeq: 0 }),
    ]);
    latest().push(welcome(1, 0));
    expect([live.state, live.sessionId, states]).toEqual(['open', SID, ['open']]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('numbers messages from 1, holds them until welcome, and checks each one', async () => {
    const { live } = begin();
    live.send(say, { text: 'a' }); // before the start answers
    await tick();
    latest().open();
    live.send(say, { text: 'b' }); // before welcome
    expect(latest().sent.map((m) => m.t)).toEqual(['hello']);
    latest().push(welcome(1, 0));
    live.send(say, { text: 'c' }); // open: straight out
    expect(() => live.send(say, { text: 5 } as never)).toThrow();
    live.send(say, { text: 'd' });
    const sent = latest().sent.slice(1);
    expect(sent.map((m) => [m.seq, m.text, m.sid])).toEqual([
      [1, 'a', SID],
      [2, 'b', SID],
      [3, 'c', SID],
      [4, 'd', SID],
    ]);
    expect(new Set(sent.map((m) => m.id)).size).toBe(4);
  });

  it('queues while down, renews the ticket after the backoff, and sends only what the server lacks', async () => {
    const { live, states, inbox } = await opened();
    live.send(say, { text: 'a' });
    live.send(say, { text: 'b' });
    latest().push(from(3, 'note.echo', { text: 'a' }));
    latest().drop(1006);
    expect(live.state).toBe('reconnecting');
    live.send(say, { text: 'c' });

    await tick(499);
    expect([FakeSocket.made.length, fetch.mock.calls.length]).toEqual([1, 0]);
    await tick(1);
    expect(fetch).toHaveBeenCalledWith(
      `http://api.test/v1/realtime/sessions/${SID}/ticket`,
      expect.objectContaining({ method: 'POST' }),
    );
    const second = latest();
    expect(second.url).toContain('ticket=t1');
    second.open();
    expect(second.sent[0]).toMatchObject({ t: 'hello', lastServerSeq: 3 });

    // The server resends after 3 (a duplicate of 3 slips in too), then welcome: it logged a and b.
    second.push(from(3, 'note.echo', { text: 'a' }));
    second.push(from(5, 'note.echo', { text: 'b' }));
    second.push(welcome(6, 2));
    expect(second.sent.slice(1).map((m) => [m.seq, m.text])).toEqual([[3, 'c']]);
    expect(inbox.map((m) => m.text)).toEqual(['a', 'b']);
    expect(states).toEqual(['open', 'reconnecting', 'open']);

    // Dropped again before c was logged: c goes again; the hello counts welcome's seq.
    second.drop(1006);
    await tick(500);
    latest().open();
    expect(latest().sent[0]).toMatchObject({ lastServerSeq: 6 });
    latest().push(welcome(7, 2));
    expect(
      latest()
        .sent.slice(1)
        .map((m) => m.text),
    ).toEqual(['c']);
  });

  it('numbers on after an earlier client of the same session (resumed after a reload)', async () => {
    const { live } = begin();
    live.send(say, { text: 'after the reload' });
    await tick();
    latest().open();
    latest().push(welcome(9, 3)); // the session logged three client messages before this client
    live.send(say, { text: 'next' });
    expect(
      latest()
        .sent.slice(1)
        .map((m) => [m.seq, m.text]),
    ).toEqual([
      [4, 'after the reload'],
      [5, 'next'],
    ]);
  });

  it('waits longer after each failed try, and from the start again after a welcome', async () => {
    await opened();
    const waits: number[] = [];
    for (let i = 0; i < 6; i++) {
      latest().drop(1006);
      const made = FakeSocket.made.length;
      let waited = 0;
      while (FakeSocket.made.length === made) {
        await tick(100);
        waited += 100;
      }
      waits.push(waited);
    }
    expect(waits).toEqual([500, 1000, 2000, 4000, 8000, 10_000]);
    latest().open();
    latest().push(welcome(2, 0));
    latest().drop(1011);
    await tick(500);
    expect(FakeSocket.made).toHaveLength(8);
  });

  it('spreads reconnects: between half and all of a doubling delay, at most 10 s', () => {
    expect([0, 1, 2, 5, 9].map((n) => reconnectDelay(n, () => 0))).toEqual([
      500, 1000, 2000, 10_000, 10_000,
    ]);
    expect(reconnectDelay(1, () => 1)).toBe(500);
  });

  it.each([CLOSE_CODES.refused, 1009, CLOSE_CODES.replaced, CLOSE_CODES.ended])(
    'stays closed after %i',
    async (code) => {
      const { live, states } = await opened();
      latest().drop(code);
      await tick(60_000);
      expect([live.state, live.reason, states]).toEqual(['closed', { code }, ['open', 'closed']]);
      expect([FakeSocket.made.length, fetch.mock.calls.length]).toEqual([1, 0]);
      live.send(say, { text: 'too late' });
      expect(latest().sent).toHaveLength(1);
    },
  );

  it('renews a refused ticket right away, and backs off when it is refused twice in a row', async () => {
    const { live } = begin();
    await tick();
    latest().open();
    latest().drop(CLOSE_CODES.ticket); // the start's ticket expired before it was used
    expect(live.state).toBe('connecting');
    await tick();
    expect([fetch.mock.calls.length, FakeSocket.made.length]).toEqual([1, 2]);
    latest().open();
    latest().drop(CLOSE_CODES.ticket);
    await tick(499);
    expect(fetch).toHaveBeenCalledOnce();
    await tick(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps trying while the network or the server is down; stops when a ticket is refused', async () => {
    const { live } = await opened();
    renewals = [new TypeError('fetch failed'), 500, 429, 409];
    latest().drop(1006);
    await tick(500 + 1000 + 2000 + 4000);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(FakeSocket.made).toHaveLength(1);
    expect(live.state).toBe('closed');
    expect(live.reason).toEqual({ error: expect.objectContaining({ status: 409 }) });
  });

  it('closes when the start fails, and never opens a socket after close()', async () => {
    const failed = begin({ start: () => Promise.reject(new TypeError('offline')) });
    await tick();
    expect(failed.live.reason).toEqual({ error: new TypeError('offline') });

    const early = begin();
    early.live.close();
    await tick();
    expect(FakeSocket.made).toHaveLength(0);

    const { live, states } = await opened();
    live.close();
    latest().drop(1000);
    await tick(60_000);
    expect([latest().closedWith, live.state, live.reason]).toEqual([1000, 'closed', undefined]);
    expect([states, FakeSocket.made.length]).toEqual([['open', 'closed'], 1]);

    // Closed while a ticket is on its way: the failed renewal changes nothing.
    const midway = await opened();
    let fail = () => {};
    fetch.mockImplementationOnce(
      () =>
        new Promise<Response>((_, reject) => {
          fail = () => reject(new TypeError('fetch failed'));
        }),
    );
    latest().drop(1006);
    await tick(500);
    midway.live.close();
    fail();
    await tick(60_000);
    expect(midway.states).toEqual(['open', 'reconnecting', 'closed']);
    expect(FakeSocket.made).toHaveLength(2);
  });

  it("uses the platform's WebSocket unless given one", async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    begin({ WebSocket: undefined });
    await tick();
    expect(FakeSocket.made).toHaveLength(1);
    vi.stubGlobal('WebSocket', undefined);
    expect(() => begin({ WebSocket: undefined })).toThrow(/needs a WebSocket/);
    vi.unstubAllGlobals();
  });

  it('skips server frames it cannot read and keeps the session', async () => {
    const { live, inbox } = await opened();
    latest().push(from(2, 'note.newer', { text: 'from a newer API' }));
    latest().push('{nope');
    latest().push(from(3, 'note.echo', { text: 'still here' }));
    expect(inbox.map((m) => m.text)).toEqual(['still here']);
    expect(live.state).toBe('open');
  });
});

describe('keep-alive', () => {
  it('takes a socket quiet for 25 s as dead and reconnects; any frame, a beat too, keeps it', async () => {
    const { live, inbox, states } = await opened();
    const first = latest();
    await tick(24_000);
    first.push(BEAT);
    await tick(24_000);
    first.push(from(2, 'note.echo', { text: 'still here' }));
    await tick(24_999);
    expect([first.closed, FakeSocket.made.length]).toEqual([false, 1]);
    expect(inbox.map((m) => m.text)).toEqual(['still here']); // beats reach no one

    await tick(1);
    expect([first.closed, live.state]).toEqual([true, 'reconnecting']);
    await tick(500);
    latest().open();
    expect(latest().sent[0]).toMatchObject({ t: 'hello', lastServerSeq: 2 });
    latest().push(welcome(3, 0));
    first.drop(1006); // the old socket's close, much later, changes nothing
    expect(states).toEqual(['open', 'reconnecting', 'open']);
  });

  it('gives up on a socket that never opens after 25 s', async () => {
    begin();
    await tick(25_000);
    expect(latest().closed).toBe(true);
    await tick(500);
    expect([FakeSocket.made.length, latest().url]).toEqual([2, expect.stringContaining('t1')]);
  });

  it('drops the socket when the device goes offline, and reconnects at once when it is back', async () => {
    const device = new EventTarget();
    const unfollow = vi.fn(device.removeEventListener.bind(device));
    vi.stubGlobal('addEventListener', device.addEventListener.bind(device));
    vi.stubGlobal('removeEventListener', unfollow);
    const { live, states } = await opened();
    device.dispatchEvent(new Event('online')); // already open: nothing to do
    expect(fetch).not.toHaveBeenCalled();

    device.dispatchEvent(new Event('offline'));
    expect([latest().closed, live.state]).toEqual([true, 'reconnecting']);
    renewals = [new TypeError('offline'), new TypeError('offline'), new TypeError('offline')];
    await tick(500 + 1000 + 2000); // three tries fail; the next would wait 4 s
    expect(fetch).toHaveBeenCalledTimes(3);
    device.dispatchEvent(new Event('online'));
    await tick();
    expect([fetch.mock.calls.length, FakeSocket.made.length]).toEqual([4, 2]);
    latest().open();
    latest().push(welcome(2, 0));
    expect(states).toEqual(['open', 'reconnecting', 'open']);

    live.close();
    expect(unfollow.mock.calls.map(([type]) => type).sort()).toEqual(['offline', 'online']);
    vi.unstubAllGlobals();
  });
});

describe('the outbox across a reload', () => {
  /** Storage that outlives a client, as localStorage outlives a page: one entry per session. */
  function memoryStorage() {
    const entries = new Map<string, string>();
    return {
      entries,
      saved: () => JSON.parse(entries.get(SID) ?? '[]') as Frame[],
      load: vi.fn((id: string) => JSON.parse(entries.get(id) ?? 'null')),
      save: vi.fn((id: string, messages: unknown[]) => {
        if (messages.length) entries.set(id, JSON.stringify(messages));
        else entries.delete(id);
      }),
    };
  }
  /** A client message an earlier page saved. */
  const saidBefore = (seq: number, text: string) => ({
    t: 'note.say',
    id: uuidv7(),
    seq,
    at: new Date().toISOString(),
    text,
  });
  const sentOn = (socket: FakeSocket) => socket.sent.slice(1).map((m) => [m.seq, m.text]);

  it('a reload during an outage: what no welcome covered goes out once, first and in order', async () => {
    const storage = memoryStorage();
    const before = await opened({ outbox: storage });
    before.live.send(say, { text: 'a' });
    before.live.send(say, { text: 'b' }); // they reach the server, but no welcome says so
    const reached = latest().sent.slice(1);
    latest().drop(1006); // the network goes; the child goes on answering
    before.live.send(say, { text: 'c' });
    before.live.send(say, { text: 'd' });
    await tick();
    const waiting = storage.saved();
    expect(waiting.map((m) => [m.seq, m.text])).toEqual([
      [1, 'a'],
      [2, 'b'],
      [3, 'c'],
      [4, 'd'],
    ]);

    // The page reloads, which closes nothing: close() leaves the copy too. The new page resumes
    // the session, and the child answers before it is back.
    before.live.close();
    const after = begin({ outbox: storage });
    after.live.send(say, { text: 'e' });
    await tick();
    const socket = latest();
    socket.open();
    socket.push(welcome(4, 2)); // the server logged a and b
    expect(sentOn(socket)).toEqual([
      [3, 'c'],
      [4, 'd'],
      [5, 'e'],
    ]);
    // c and d keep their ids: a server that had logged them anyway would drop them as duplicates.
    const resent = socket.sent.slice(1);
    expect(resent.slice(0, 2).map((m) => m.id)).toEqual(waiting.slice(2).map((m) => m.id));
    // What reached the log: each message once, numbered on from 1.
    const log = [...reached, ...resent];
    expect(log.map((m) => [m.seq, m.text])).toEqual([
      [1, 'a'],
      [2, 'b'],
      [3, 'c'],
      [4, 'd'],
      [5, 'e'],
    ]);
    expect(new Set(log.map((m) => m.id)).size).toBe(5);

    // Sent but not yet covered, they stay saved; the next welcome covers them and clears the copy.
    await tick();
    expect(storage.saved().map((m) => m.text)).toEqual(['c', 'd', 'e']);
    socket.drop(1006);
    await tick(500);
    latest().open();
    latest().push(welcome(6, 5));
    await tick();
    expect([sentOn(latest()), storage.entries.size]).toEqual([[], 0]);
  });

  it('numbers on after the saved copy or the log, whichever is further, and resends nothing logged', async () => {
    const storage = memoryStorage();
    storage.entries.set(SID, JSON.stringify([saidBefore(3, 'c'), saidBefore(4, 'd')]));
    const first = begin({ outbox: storage });
    first.live.send(say, { text: 'e' });
    await tick();
    latest().open();
    latest().push(welcome(7, 4)); // c and d were logged, but their welcome never came
    first.live.send(say, { text: 'f' });
    expect(sentOn(latest())).toEqual([
      [5, 'e'],
      [6, 'f'],
    ]);
    first.live.close();

    // A page whose last save didn't land: its copy stops at c, but the log has more.
    const behind = memoryStorage();
    behind.entries.set(SID, JSON.stringify([saidBefore(3, 'c')]));
    const second = begin({ outbox: behind });
    second.live.send(say, { text: 'g' });
    await tick();
    latest().open();
    latest().push(welcome(9, 6));
    expect(sentOn(latest())).toEqual([[7, 'g']]);
  });

  it('a second reload before the welcome loses nothing', async () => {
    const storage = memoryStorage();
    storage.entries.set(SID, JSON.stringify([saidBefore(3, 'c')]));
    const first = begin({ outbox: storage });
    first.live.send(say, { text: 'd' });
    await tick();
    first.live.close(); // reloaded again before the socket opened
    expect(storage.saved().map((m) => [m.seq, m.text])).toEqual([
      [3, 'c'],
      [4, 'd'],
    ]);
    begin({ outbox: storage });
    await tick();
    latest().open();
    latest().push(welcome(5, 2));
    expect(sentOn(latest())).toEqual([
      [3, 'c'],
      [4, 'd'],
    ]);
  });

  it.each([
    [CLOSE_CODES.ended, 0],
    [CLOSE_CODES.refused, 0],
    [1009, 0],
    [CLOSE_CODES.replaced, 1],
  ])('after close code %i the saved copy holds %i messages', async (code, left) => {
    const storage = memoryStorage();
    const { live } = await opened({ outbox: storage });
    live.send(say, { text: 'a' });
    latest().drop(code);
    await tick();
    expect(storage.saved()).toHaveLength(left);
  });

  it('closed while the copy loads: no socket, and the copy stays', async () => {
    const storage = memoryStorage();
    storage.entries.set(SID, JSON.stringify([saidBefore(1, 'a')]));
    let release = () => {};
    const slow = {
      load: (id: string) =>
        new Promise((resolve) => {
          release = () => resolve(storage.load(id));
        }),
      save: storage.save,
    };
    const { live } = begin({ outbox: slow as never });
    await tick();
    live.close();
    release();
    await tick(60_000);
    expect([FakeSocket.made.length, storage.save.mock.calls.length]).toEqual([0, 0]);
  });

  it('storage that fails never breaks the session, and the warning never quotes what was stored', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const quota = Object.assign(new Error('my secret answer'), { name: 'QuotaExceededError' });
    const outboxes = [
      { load: () => JSON.parse('my secret answer'), save: vi.fn() },
      { load: async () => [], save: vi.fn(() => Promise.reject(quota)) },
      { load: () => 'my secret answer', save: vi.fn() },
      { load: () => [{ t: 'note.say', seq: 1, text: 'my secret answer' }], save: vi.fn() },
      { load: () => [saidBefore(2, 'x'), saidBefore(2, 'y')], save: vi.fn() },
    ];
    for (const outbox of outboxes) {
      const { live, states } = begin({ outbox: outbox as never });
      live.send(say, { text: 'a' });
      await tick();
      latest().open();
      latest().push(welcome(1, 0));
      live.send(say, { text: 'b' });
      await tick();
      expect([states, sentOn(latest())]).toEqual([
        ['open'],
        [
          [1, 'a'],
          [2, 'b'],
        ],
      ]);
      live.close();
    }
    // Once per session, whatever failed and however often.
    expect(warn.mock.calls.map(([line]) => line)).toEqual([
      expect.stringContaining('load failed (SyntaxError)'),
      expect.stringContaining('save failed (QuotaExceededError)'),
      expect.stringContaining('load failed (not a list of messages)'),
      expect.stringContaining('load failed (not a list of messages)'),
      expect.stringContaining('load failed (not a list of messages)'),
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret');
    // A copy that couldn't be read is never written over: only the readable one was saved to.
    expect(outboxes.map((outbox) => outbox.save.mock.calls.length > 0)).toEqual([
      false,
      true,
      false,
      false,
      false,
    ]);
  });

  it('saves one at a time, in order, so a slow storage never ends with an older copy', async () => {
    const writes: { texts: unknown[]; done: () => void }[] = [];
    let kept: unknown[] = [];
    const slow = {
      load: async () => [],
      save: (_id: string, messages: Frame[]) =>
        new Promise<void>((resolve) => {
          const texts = messages.map((m) => m.text);
          writes.push({
            texts,
            done: () => {
              kept = texts;
              resolve();
            },
          });
        }),
    };
    const { live } = begin({ outbox: slow as never });
    await tick(); // loaded: the first save is under way
    live.send(say, { text: 'a' });
    live.send(say, { text: 'b' });
    await tick();
    expect(writes).toHaveLength(1); // a and b wait for it, as one save
    writes[0]?.done();
    await tick();
    live.send(say, { text: 'c' });
    await tick();
    expect(writes.map((w) => w.texts)).toEqual([[], ['a', 'b']]);
    writes[1]?.done();
    await tick();
    writes[2]?.done();
    await tick();
    expect([writes.length, kept]).toEqual([3, ['a', 'b', 'c']]);
  });

  it('stores nothing without one', async () => {
    const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('localStorage', storage);
    const { live } = await opened();
    live.send(say, { text: 'a' });
    latest().drop(1006);
    await tick(500);
    expect(Object.values(storage).flatMap((f) => f.mock.calls)).toEqual([]);
    vi.unstubAllGlobals();
  });
});
