import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrototypeTestChannel } from '../../../../../app-shell/test/prototype-channel.ts';
import { PROTOTYPE_LIVENESS, PROTOTYPE_REPLY, PROTOTYPE_WAIT } from './prototype-bridge.ts';
import { watchPrototypeDocument } from './prototype-document.ts';

const origin = 'https://app.example.test';
const navigation = crypto.randomUUID();
const journeys = [{ key: 'write', title: 'Write a note', steps: 2 }];
let session: ReturnType<typeof watchPrototypeDocument>;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  session?.close();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
function fixture(expectedOrigin = origin) {
  const source = { postMessage: vi.fn() } as unknown as Window;
  const publish = vi.fn();
  session = watchPrototypeDocument({
    origin: expectedOrigin,
    navigation,
    source: () => source,
    publish,
  });
  let channel = new PrototypeTestChannel();
  const announce = (patch = {}, from = expectedOrigin, sender = source) => {
    channel = new PrototypeTestChannel();
    window.dispatchEvent(
      new MessageEvent('message', {
        source: sender,
        origin: from,
        ports: [channel.port2 as unknown as MessagePort],
        data: JSON.stringify({
          type: 'ape:prototype:hello',
          version: 2,
          navigation,
          hello: 'a'.repeat(32),
          ...patch,
        }),
      }),
    );
    return channel;
  };
  const nonce = () =>
    JSON.parse(vi.mocked(source.postMessage).mock.calls.at(-1)?.[0] ?? '{}').document;
  const data = (type = 'reply', patch = {}) => ({
    type: `ape:prototype:${type}`,
    version: 2,
    navigation,
    document: nonce(),
    ...(type === 'reply' ? { journeys } : { counter: 1 }),
    ...patch,
  });
  const send = (value: ReturnType<typeof data> | string = data()) => {
    channel.port1.postMessage(typeof value === 'string' ? value : JSON.stringify(value));
    if (typeof value !== 'string' && value.type === 'ape:prototype:reply')
      channel.port1.postMessage(JSON.stringify(data('heartbeat')));
  };
  return { source, publish, nonce, data, send, announce, port: () => channel.port1 };
}

describe('bounded document liveness decision table', () => {
  it('accepts a late hello after the initial deadline, but discovery still needs its own beat', () => {
    const f = fixture();
    vi.advanceTimersByTime(PROTOTYPE_WAIT);
    expect(session.alive()).toBe(false);
    expect(f.publish).toHaveBeenLastCalledWith({ failure: 'failed', recoverable: true });
    f.announce();
    f.port().postMessage(JSON.stringify(f.data()));
    expect(session.alive()).toBe(false);
    f.send(f.data('heartbeat'));
    expect(session.alive()).toBe(true);
    expect(f.publish).toHaveBeenLastCalledWith({ journeys });
  });
  it('expiry cannot be revived by a stale nonce, unordered beat, window beat or another window', () => {
    const f = fixture();
    f.announce();
    f.send();
    vi.advanceTimersByTime(PROTOTYPE_LIVENESS);
    f.send(f.data('heartbeat', { counter: 1 }));
    f.send(f.data('heartbeat', { document: crypto.randomUUID(), counter: 2 }));
    window.dispatchEvent(
      new MessageEvent('message', {
        source: f.source,
        origin,
        data: JSON.stringify(f.data('heartbeat', { counter: 2 })),
      }),
    );
    f.announce({}, origin, {} as Window);
    expect(session.alive()).toBe(false);
    expect(f.publish).toHaveBeenLastCalledWith({ failure: 'failed', recoverable: true });
  });
  it.each(['origin', 'navigation', 'port'])(
    'an expired document still refuses a bad hello (%s) and cannot revive after that refusal',
    (kind) => {
      const f = fixture();
      f.announce();
      f.send();
      vi.advanceTimersByTime(PROTOTYPE_LIVENESS);
      if (kind === 'port')
        window.dispatchEvent(
          new MessageEvent('message', {
            source: f.source,
            origin,
            data: JSON.stringify({
              type: 'ape:prototype:hello',
              version: 2,
              navigation,
              hello: 'a'.repeat(32),
            }),
          }),
        );
      else
        f.announce(
          kind === 'navigation' ? { navigation: crypto.randomUUID() } : {},
          kind === 'origin' ? 'https://other.example.test' : origin,
        );
      expect(f.publish).toHaveBeenLastCalledWith(
        expect.objectContaining({
          failure: 'reply',
          cause: expect.objectContaining({ code: kind }),
        }),
      );
      const calls = f.publish.mock.calls.length;
      f.announce();
      f.send();
      expect(f.publish).toHaveBeenCalledTimes(calls);
      expect(session.alive()).toBe(false);
    },
  );
  it.each(['https://app.example.test', 'https://app.example.test:444', 'http://127.0.0.1:49171'])(
    'every nonce reply and channel handoff targets exactly the framed origin %s',
    (expectedOrigin) => {
      const f = fixture(expectedOrigin);
      for (let load = 0; load < 3; load++) {
        f.announce();
        f.send();
      }
      const calls = vi.mocked(f.source.postMessage).mock.calls;
      expect(calls).toHaveLength(3);
      for (const [data, target] of calls) {
        expect(target).toBe(expectedOrigin);
        expect(target).not.toBe('*');
        expect(JSON.parse(data).type).toBe('ape:prototype:discover');
      }
    },
  );
  it('hello again immediately revokes the prior document port and nonce, even if the WindowProxy is unchanged', () => {
    const f = fixture();
    f.announce();
    f.send();
    const oldNonce = f.nonce();
    const oldPort = f.port();
    vi.advanceTimersByTime(3_000);
    f.announce();
    expect(f.nonce()).not.toBe(oldNonce);
    expect(oldPort.peer?.close).toHaveBeenCalledOnce();
    expect(session.alive()).toBe(false);
    expect(f.publish).toHaveBeenLastCalledWith({});
    vi.advanceTimersByTime(PROTOTYPE_LIVENESS - 1);
    for (const document of [oldNonce, crypto.randomUUID(), undefined]) {
      f.send(f.data('heartbeat', { document, counter: 100 }));
      expect(session.alive()).toBe(false);
    }
    oldPort.postMessage(JSON.stringify(f.data('heartbeat', { document: oldNonce, counter: 101 })));
    vi.advanceTimersByTime(1);
    expect(f.publish).toHaveBeenLastCalledWith({ failure: 'silent', recoverable: true });
  });
  it('a queued callback from a revoked hello cannot renew the new hello deadline', () => {
    const f = fixture();
    f.announce();
    f.send();
    const callback = f.port().peer?.onmessage;
    const old = f.data('heartbeat', { counter: 100 });
    f.announce();
    vi.advanceTimersByTime(PROTOTYPE_LIVENESS - 1);
    callback?.(new MessageEvent('message', { data: JSON.stringify(old) }));
    vi.advanceTimersByTime(1);
    expect(f.publish).toHaveBeenLastCalledWith({ failure: 'silent', recoverable: true });
  });
  it('a copied nonce sent through window.name/storage replay messages cannot keep a never-hello replacement alive', () => {
    const f = fixture();
    f.announce();
    f.send();
    const old = f.data('heartbeat');
    for (let counter = 2; counter <= 4; counter++) {
      vi.advanceTimersByTime(3_000);
      window.dispatchEvent(
        new MessageEvent('message', {
          origin,
          source: f.source,
          data: JSON.stringify({ ...old, counter }),
        }),
      );
    }
    vi.advanceTimersByTime(1_001);
    expect(f.publish).toHaveBeenLastCalledWith({ failure: 'failed', recoverable: true });
  });
  it('reply alone is insufficient; a current hello plus an ordered heartbeat proves an interactive document alive', () => {
    const f = fixture();
    window.dispatchEvent(
      new MessageEvent('message', {
        origin,
        source: f.source,
        data: JSON.stringify(f.data('heartbeat')),
      }),
    );
    expect(session.alive()).toBe(false);
    f.announce();
    f.port().postMessage(JSON.stringify(f.data()));
    expect(session.alive()).toBe(false);
    f.send(f.data('heartbeat'));
    expect(session.alive()).toBe(true);
  });
  it.each([
    'origin',
    'null',
    'source',
    'navigation',
    'version',
    'extra',
    'missing port',
    'two ports',
    'oversized',
    'object',
    'malformed',
  ])('a refused hello cannot revoke or renew the current document: %s', (kind) => {
    const f = fixture();
    f.announce();
    f.send();
    vi.advanceTimersByTime(PROTOTYPE_LIVENESS - 1);
    const channel = new PrototypeTestChannel();
    const data = {
      type: 'ape:prototype:hello',
      version: 2,
      navigation,
      hello: 'b'.repeat(32),
      ...(kind === 'navigation' ? { navigation: crypto.randomUUID() } : {}),
      ...(kind === 'version' ? { version: 1 } : {}),
      ...(kind === 'extra' ? { actions: [] } : {}),
      ...(kind === 'malformed' ? { hello: 'x' } : {}),
    };
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: kind === 'origin' ? 'https://other.test' : kind === 'null' ? 'null' : origin,
        source: kind === 'source' ? ({} as Window) : f.source,
        ports:
          kind === 'missing port'
            ? []
            : kind === 'two ports'
              ? [channel.port1 as unknown as MessagePort, channel.port2 as unknown as MessagePort]
              : [channel.port2 as unknown as MessagePort],
        data:
          kind === 'object'
            ? data
            : JSON.stringify(data) + (kind === 'oversized' ? ' '.repeat(513) : ''),
      }),
    );
    vi.advanceTimersByTime(1);
    // A hello from the framed window that breaks the origin or port rule fails at once, with its cause.
    const causes: Record<string, object> = {
      origin: { code: 'origin', seen: 'https://other.test', expected: origin },
      null: { code: 'opaque', expected: origin },
      navigation: { code: 'navigation' },
      version: { code: 'hello' },
      extra: { code: 'hello' },
      malformed: { code: 'hello' },
      'missing port': { code: 'port' },
      'two ports': { code: 'port' },
    };
    const cause = causes[kind];
    expect(f.publish).toHaveBeenLastCalledWith(
      cause ? { failure: 'reply', cause } : { failure: 'failed', recoverable: true },
    );
  });
  it.each([
    ['http://localhost:4702', 'http://127.0.0.1:4702'],
    ['http://127.0.0.1:4702', 'http://localhost:4702'],
    ['http://[::1]:4702', 'http://127.0.0.1:4702'],
    ['http://localhost:4702', 'http://[::1]:4702'],
  ])(
    'a hello from %s is accepted for %s (same port, loopback spelling) and answered there',
    (seen, expectedOrigin) => {
      const f = fixture(expectedOrigin);
      f.announce({}, seen);
      f.send();
      expect(session.alive()).toBe(true);
      expect(vi.mocked(f.source.postMessage).mock.calls[0]?.[1]).toBe(seen);
    },
  );
  it.each([
    ['http://localhost:4703', 'http://127.0.0.1:4702'],
    ['https://localhost:4702', 'http://127.0.0.1:4702'],
    ['http://example.test:4702', 'http://127.0.0.1:4702'],
    ['http://127.0.0.1:4702', 'http://app.example.test:4702'],
  ])('a hello from %s is refused for %s, and the card says what it saw', (seen, expectedOrigin) => {
    const f = fixture(expectedOrigin);
    f.announce({}, seen);
    expect(f.publish).toHaveBeenLastCalledWith({
      failure: 'reply',
      cause: { code: 'origin', seen, expected: expectedOrigin },
    });
    expect(f.source.postMessage).not.toHaveBeenCalled();
  });
  it('waiting has no controls; hello issues a nonce and needs journeys plus a current-port heartbeat', () => {
    const f = fixture();
    expect(f.publish).toHaveBeenLastCalledWith({});
    expect(session.alive()).toBe(false);
    f.announce();
    expect(session.alive()).toBe(false);
    f.send();
    expect(session.alive()).toBe(true);
    expect(f.publish).toHaveBeenLastCalledWith({ journeys });
    vi.advanceTimersByTime(PROTOTYPE_LIVENESS - 1);
    f.send(JSON.stringify(f.data())); // A repeated reply cannot renew the proof.
    vi.advanceTimersByTime(1);
    expect(session.alive()).toBe(false);
    expect(f.publish).toHaveBeenLastCalledWith({ failure: 'failed', recoverable: true });
  });
  it('ordered heartbeats keep the current document alive across many deadlines', () => {
    const f = fixture();
    f.announce();
    f.send();
    for (let counter = 2; counter <= 21; counter++) {
      vi.advanceTimersByTime(3_000);
      f.send(f.data('heartbeat', { counter }));
      expect(session.alive()).toBe(true);
    }
    expect(f.publish.mock.calls).toEqual([[{}], [{}], [{ journeys }]]);
    vi.advanceTimersByTime(PROTOTYPE_LIVENESS);
    expect(f.publish).toHaveBeenLastCalledWith({ failure: 'failed', recoverable: true });
  });
  it('expiry disables controls, but an increasing current-port heartbeat revives the same document', () => {
    const f = fixture();
    f.announce();
    f.send();
    vi.advanceTimersByTime(PROTOTYPE_LIVENESS);
    expect(session.alive()).toBe(false);
    expect(f.publish).toHaveBeenLastCalledWith({ failure: 'failed', recoverable: true });
    f.send(f.data('heartbeat', { counter: 2 }));
    expect(session.alive()).toBe(true);
    expect(f.publish).toHaveBeenLastCalledWith({ journeys });
  });
  it('a reload resets controls and counter, rotates the challenge and replaces the deadline', () => {
    const f = fixture();
    f.announce();
    f.send();
    f.send(f.data('heartbeat', { counter: 100 }));
    const old = f.nonce();
    vi.advanceTimersByTime(PROTOTYPE_LIVENESS - 1);
    f.announce();
    expect(f.nonce()).not.toBe(old);
    expect(f.publish).toHaveBeenLastCalledWith({});
    f.send(JSON.stringify(f.data('reply', { document: old })));
    f.send(f.data('heartbeat', { document: old, counter: 101 }));
    expect(session.alive()).toBe(false);
    vi.advanceTimersByTime(PROTOTYPE_LIVENESS - 1);
    f.send();
    f.send(f.data('heartbeat'));
    expect(session.alive()).toBe(true);
    vi.advanceTimersByTime(PROTOTYPE_LIVENESS);
    expect(session.alive()).toBe(false);
  });
  it('duplicate or decreasing counters never renew, even when the challenge matches', () => {
    const f = fixture();
    f.announce();
    f.send();
    f.send(f.data('heartbeat', { counter: 10 }));
    vi.advanceTimersByTime(PROTOTYPE_LIVENESS - 1);
    for (const counter of [10, 9, 1]) f.send(f.data('heartbeat', { counter }));
    vi.advanceTimersByTime(1);
    expect(f.publish).toHaveBeenLastCalledWith({ failure: 'failed', recoverable: true });
  });
  it.each([
    { counter: 0 },
    { counter: -1 },
    { counter: 1.5 },
    { counter: '1' },
    { counter: Number.MAX_SAFE_INTEGER + 1 },
    { counter: null },
    { navigation: crypto.randomUUID() },
    { document: crypto.randomUUID() },
    { document: 'old' },
    { version: 1 },
    { type: 'approve' },
    { journeys },
    { token: 'private' },
    { extra: true },
  ])('a malformed heartbeat cannot extend the deadline: %j', (patch) => {
    const f = fixture();
    f.announce();
    f.send();
    vi.advanceTimersByTime(PROTOTYPE_LIVENESS - 1);
    f.send(f.data('heartbeat', { counter: 2, ...patch }));
    vi.advanceTimersByTime(1);
    expect(f.publish).toHaveBeenLastCalledWith({ failure: 'failed', recoverable: true });
  });
  it.each(['oversized', 'object', 'broken JSON'])('%s cannot renew readiness', (kind) => {
    const f = fixture();
    f.announce();
    f.send();
    vi.advanceTimersByTime(PROTOTYPE_LIVENESS - 1);
    const value = JSON.stringify(f.data('heartbeat', { counter: 2 }));
    f.port().postMessage(
      kind === 'oversized' ? value + ' '.repeat(513) : kind === 'object' ? JSON.parse(value) : '{',
    );
    vi.advanceTimersByTime(1);
    expect(f.publish).toHaveBeenLastCalledWith({ failure: 'failed', recoverable: true });
  });
  it.each(['message', 'action'])('a late %s requires a new current-port proof', (kind) => {
    const f = fixture();
    f.announce();
    f.send();
    vi.spyOn(performance, 'now').mockReturnValue(PROTOTYPE_LIVENESS + 1);
    if (kind === 'message') f.send(f.data('heartbeat', { counter: 2 }));
    expect(session.alive()).toBe(kind === 'message');
    expect(f.publish).toHaveBeenLastCalledWith(
      kind === 'message' ? { journeys } : { failure: 'failed', recoverable: true },
    );
  });
  it('a reply over the size limit or with a broken envelope fails at once with its cause', () => {
    const f = fixture();
    f.announce();
    f.port().postMessage('x'.repeat(PROTOTYPE_REPLY + 1));
    expect(f.publish).toHaveBeenLastCalledWith({
      failure: 'reply',
      cause: { code: 'too-long', length: PROTOTYPE_REPLY + 1, limit: PROTOTYPE_REPLY },
    });
    expect(session.alive()).toBe(false);
    const g = fixture();
    g.announce();
    g.send(g.data('reply', { version: 0 }));
    expect(g.publish).toHaveBeenLastCalledWith({ failure: 'reply', cause: { code: 'malformed' } });
  });
  it('a reply refused for its journeys keeps the others and publishes what was left out', () => {
    const f = fixture();
    f.announce();
    f.send(f.data('reply', { journeys: [...journeys, { key: 'bad key', title: 'x', steps: 1 }] }));
    expect(f.publish).toHaveBeenLastCalledWith({ journeys, left: [{ reason: 'key' }] });
  });
  describe('a hidden page', () => {
    const show = (hidden: boolean) => {
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
      document.dispatchEvent(new Event('visibilitychange'));
    };
    it('never runs a deadline out; shown again, the exchange completes in a fresh window', () => {
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      const f = fixture();
      f.announce();
      vi.advanceTimersByTime(PROTOTYPE_LIVENESS * 3);
      expect(f.publish).not.toHaveBeenCalledWith(
        expect.objectContaining({ failure: expect.anything() }),
      );
      show(false);
      vi.advanceTimersByTime(PROTOTYPE_LIVENESS - 1);
      f.send();
      expect(f.publish).toHaveBeenLastCalledWith({ journeys });
      expect(session.alive()).toBe(true);
    });
    it('a page hidden before the first hello keeps its eleven seconds for when it is shown', () => {
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      const f = fixture();
      vi.advanceTimersByTime(PROTOTYPE_WAIT * 3);
      expect(f.publish).toHaveBeenLastCalledWith({});
      show(false);
      vi.advanceTimersByTime(PROTOTYPE_WAIT);
      expect(f.publish).toHaveBeenLastCalledWith({ failure: 'failed', recoverable: true });
    });
    it('a page that stays visible still fails at the deadline, naming the silence', () => {
      const f = fixture();
      f.announce();
      show(true);
      show(false);
      vi.advanceTimersByTime(PROTOTYPE_LIVENESS - 1);
      expect(f.publish).toHaveBeenLastCalledWith({});
      vi.advanceTimersByTime(1);
      expect(f.publish).toHaveBeenLastCalledWith({ failure: 'silent', recoverable: true });
    });
  });
  describe('a deadline seen late (this page slept; the app was not measured)', () => {
    let skew = 0;
    beforeEach(() => {
      skew = 0;
      const clock = performance.now.bind(performance);
      vi.spyOn(performance, 'now').mockImplementation(() => clock() + skew);
    });
    /** The page sleeps `late` ms past the deadline; its timers then fire once, as in a throttled tab. */
    const sleep = (late: number, window = PROTOTYPE_LIVENESS) => {
      skew += late;
      vi.advanceTimersByTime(window);
    };
    const failed = (f: ReturnType<typeof fixture>) =>
      f.publish.mock.calls.some(([answer]) => answer.failure !== undefined);
    const playing = () => {
      const f = fixture();
      f.announce();
      f.send();
      return f;
    };
    it.each([2_000, 5_000, 9_000, 15_000])(
      'a %i ms freeze with a live app keeps the frame, and its later beats keep it',
      (freeze) => {
        const f = playing();
        sleep(freeze);
        expect(failed(f)).toBe(false);
        expect(session.alive()).toBe(true);
        for (let counter = 2; counter <= 12; counter++) {
          vi.advanceTimersByTime(3_000);
          f.send(f.data('heartbeat', { counter }));
          expect(session.alive()).toBe(true);
        }
        expect(failed(f)).toBe(false);
      },
    );
    it('a 15 s freeze then silence drops the frame one window later, not before', () => {
      const f = playing();
      sleep(15_000);
      expect(session.alive()).toBe(true);
      vi.advanceTimersByTime(PROTOTYPE_LIVENESS - 1);
      expect(failed(f)).toBe(false);
      vi.advanceTimersByTime(1);
      expect(f.publish).toHaveBeenLastCalledWith({ failure: 'failed', recoverable: true });
    });
    it('two late deadlines with no beat between them drop the frame', () => {
      const f = playing();
      sleep(15_000);
      expect(failed(f)).toBe(false);
      sleep(15_000);
      expect(f.publish).toHaveBeenLastCalledWith({ failure: 'failed', recoverable: true });
      expect(session.alive()).toBe(false);
    });
    it('late, a beat, late again: the beat gave the forgiveness back', () => {
      const f = playing();
      sleep(15_000);
      f.send(f.data('heartbeat', { counter: 2 }));
      sleep(15_000);
      expect(failed(f)).toBe(false);
      expect(session.alive()).toBe(true);
      sleep(15_000);
      expect(failed(f)).toBe(true);
    });
    it('late, a hello, late again: the hello gave the forgiveness back', () => {
      const f = playing();
      sleep(15_000);
      f.announce();
      sleep(15_000);
      expect(failed(f)).toBe(false);
      sleep(15_000);
      expect(f.publish).toHaveBeenLastCalledWith({ failure: 'silent', recoverable: true });
    });
    it('junk, a stale beat or a hello from another window does not give it back', () => {
      // (A hello from the framed window itself, from a wrong origin, fails the session at once.)
      const f = playing();
      sleep(15_000);
      f.send(f.data('heartbeat', { counter: 1 }));
      f.send('junk');
      f.send(f.data('heartbeat', { counter: 2, document: 'old' }));
      f.announce({}, origin, { postMessage: vi.fn() } as unknown as Window);
      expect(failed(f)).toBe(false);
      sleep(15_000);
      expect(f.publish).toHaveBeenLastCalledWith({ failure: 'failed', recoverable: true });
    });
    it('a timer whose clock reads just under the deadline still ends the session', () => {
      const f = playing();
      skew -= 0.1;
      vi.advanceTimersByTime(PROTOTYPE_LIVENESS);
      expect(f.publish).toHaveBeenLastCalledWith({ failure: 'failed', recoverable: true });
      expect(vi.getTimerCount()).toBe(0);
    });
    it('a deadline seen under a second late is the app being silent', () => {
      const f = playing();
      sleep(900);
      expect(f.publish).toHaveBeenLastCalledWith({ failure: 'failed', recoverable: true });
    });
    it('a hidden page grants no forgiveness: shown again, a silent app fails one window later', () => {
      const f = playing();
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      document.dispatchEvent(new Event('visibilitychange'));
      sleep(60_000, 60_000);
      expect(failed(f)).toBe(false);
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(PROTOTYPE_LIVENESS - 1);
      expect(failed(f)).toBe(false);
      vi.advanceTimersByTime(1);
      expect(f.publish).toHaveBeenLastCalledWith({ failure: 'failed', recoverable: true });
    });
    it('a failed session arms no timer when asked later', () => {
      const f = playing();
      sleep(0);
      expect(failed(f)).toBe(true);
      skew += 30_000;
      expect(session.alive()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });
  });
  it('error and disposal cancel all deadlines and ignore later traffic', () => {
    const f = fixture();
    f.announce();
    f.send();
    session.fail();
    expect(session.alive()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    session.close();
    const calls = f.publish.mock.calls.length;
    f.send();
    f.announce();
    session.fail();
    vi.advanceTimersByTime(PROTOTYPE_WAIT);
    expect(f.publish).toHaveBeenCalledTimes(calls);
  });
});
