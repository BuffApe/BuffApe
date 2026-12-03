import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrototypeTestChannel } from '../../../../../app-shell/test/prototype-channel.ts';
import { watchPrototypeDocument } from './prototype-document.ts';
import { PART_WAIT, PROTOTYPE_PART } from './prototype-part.ts';

const origin = 'https://app.example.test';
const navigation = crypto.randomUUID();
const journeys = [{ key: 'write', title: 'Write a note', steps: 2 }];
const box = { x: 4, y: 9, w: 100, h: 20 };
let session: ReturnType<typeof watchPrototypeDocument>;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  session?.close();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** A framed app that said hello from `from`, answered and beat: the studio's port is alive. */
function alive(from = origin) {
  const source = { postMessage: vi.fn() } as unknown as Window;
  session = watchPrototypeDocument({ origin, navigation, source: () => source, publish: vi.fn() });
  const hello = () => {
    const channel = new PrototypeTestChannel();
    window.dispatchEvent(
      new MessageEvent('message', {
        source,
        origin: from,
        ports: [channel.port2 as unknown as MessagePort],
        data: JSON.stringify({
          type: 'ape:prototype:hello',
          version: 2,
          navigation,
          hello: 'a'.repeat(32),
        }),
      }),
    );
    const document = JSON.parse(vi.mocked(source.postMessage).mock.calls.at(-1)?.[0] ?? '{}')
      .document as string;
    const app = (value: object) =>
      channel.port1.postMessage(JSON.stringify({ version: 2, navigation, document, ...value }));
    app({ type: 'ape:prototype:reply', journeys });
    app({ type: 'ape:prototype:heartbeat', counter: 1 });
    /** What the studio asked on this port. */
    const asks = () =>
      vi.mocked(channel.port2.postMessage).mock.calls.map(([data]) => JSON.parse(String(data)));
    const spot = (patch: object = {}) =>
      JSON.stringify({
        type: 'ape:prototype:spot',
        version: 2,
        navigation,
        document,
        ask: asks().at(-1)?.ask,
        name: 'Price',
        box,
        ...patch,
      });
    return {
      channel,
      document,
      asks,
      spot,
      answer: (text: string) => channel.port1.postMessage(text),
    };
  };
  return { hello };
}

describe("the part at a point, asked on the current hello's port", () => {
  it('asks the running app and takes its name and box', async () => {
    const app = alive().hello();
    const part = session.partAt(12.4, 30.6);
    expect(app.asks()).toEqual([
      {
        type: 'ape:prototype:part',
        version: 2,
        navigation,
        document: app.document,
        ask: 1,
        x: 12,
        y: 31,
      },
    ]);
    app.answer(app.spot());
    await expect(part).resolves.toEqual({ name: 'Price', box });
  });
  it('takes how far the app is scrolled, and refuses a scroll with anything else in it', async () => {
    const scroll = { page: { x: 0, y: 12 }, inner: { x: 0, y: 640 } };
    const app = alive().hello();
    const part = session.partAt(1, 1);
    app.answer(app.spot({ scroll }));
    await expect(part).resolves.toEqual({ name: 'Price', box, scroll });
    const next = session.partAt(1, 1);
    app.answer(app.spot({ scroll: { ...scroll, text: 'the app data' } }));
    await expect(next).resolves.toBeUndefined();
  });
  it('takes a part without a name (the studio says "this spot")', async () => {
    const app = alive().hello();
    const part = session.partAt(1, 1);
    app.answer(app.spot({ name: undefined }));
    await expect(part).resolves.toEqual({ box });
  });
  it('refuses a stale port: a new hello settles the waiting ask, and the old port is not heard', async () => {
    const watched = alive();
    const first = watched.hello();
    const part = session.partAt(1, 1);
    const second = watched.hello();
    await expect(part).resolves.toBeUndefined();
    const next = session.partAt(2, 2);
    first.answer(first.spot({ ask: 2 }));
    vi.advanceTimersByTime(PART_WAIT);
    await expect(next).resolves.toBeUndefined();
    expect(second.asks()).toHaveLength(1);
  });
  it('asks nothing of a frame whose hello came from another origin', async () => {
    const watched = alive('https://elsewhere.example.test');
    const app = watched.hello();
    await expect(session.partAt(1, 1)).resolves.toBeUndefined();
    expect(app.asks()).toEqual([]);
  });
  it('ignores an answer sent on the window instead of the port', async () => {
    const app = alive().hello();
    const part = session.partAt(1, 1);
    window.dispatchEvent(new MessageEvent('message', { origin, data: app.spot() }));
    vi.advanceTimersByTime(PART_WAIT);
    await expect(part).resolves.toBeUndefined();
  });
  it.each([
    ['too long', (s: (p?: object) => string) => s({ name: 'P' }).padEnd(PROTOTYPE_PART + 1, ' ')],
    ['malformed', () => '{"type":"ape:prototype:spot",'],
    ['an extra field', (s: (p?: object) => string) => s({ text: 'the app data' })],
    ['a name with a control character', (s: (p?: object) => string) => s({ name: 'Pr\u0007ice' })],
    ['a name too long', (s: (p?: object) => string) => s({ name: 'n'.repeat(81) })],
    [
      'a box that is not whole pixels',
      (s: (p?: object) => string) => s({ box: { ...box, x: 1.5 } }),
    ],
    ['another document', (s: (p?: object) => string) => s({ document: crypto.randomUUID() })],
  ])('refuses an answer %s, and the session stays alive', async (_, make) => {
    const app = alive().hello();
    const part = session.partAt(1, 1);
    app.answer(make(app.spot));
    await expect(part).resolves.toBeUndefined();
    expect(session.alive()).toBe(true);
  });
  it('ignores an answer to another ask, then gives up after the wait', async () => {
    const app = alive().hello();
    const part = session.partAt(1, 1);
    app.answer(app.spot({ ask: 99 }));
    vi.advanceTimersByTime(PART_WAIT);
    await expect(part).resolves.toBeUndefined();
  });
});
