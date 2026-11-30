import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrototypeInbox } from './home-challenge.ts';
import { PROTOTYPE_HEARTBEAT_PERIOD, watchPrototypeHeartbeat } from './home-heartbeat.ts';

let stop: () => void;
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('complete');
});
afterEach(() => {
  stop?.();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
function fixture() {
  const postMessage = vi.fn();
  const inbox: PrototypeInbox = {
    origin: 'https://studio.example.test',
    parent: {} as Window,
    port: { postMessage } as unknown as MessagePort,
    hello: 'a'.repeat(32),
    navigation: crypto.randomUUID(),
    nonce: crypto.randomUUID(),
    counter: 0,
    close: vi.fn(),
  };
  stop = watchPrototypeHeartbeat(inbox, inbox.nonce ?? '');
  return { inbox, postMessage };
}
const tick = () => vi.advanceTimersByTime(PROTOTYPE_HEARTBEAT_PERIOD);

describe('the embedded document renews only its own live challenge', () => {
  it('sends small ordered heartbeats to the exact studio at the named period', () => {
    const f = fixture();
    expect(f.postMessage).toHaveBeenCalledTimes(1);
    for (let counter = 2; counter <= 5; counter++) {
      tick();
      expect(f.postMessage).toHaveBeenLastCalledWith(
        JSON.stringify({
          type: 'ape:prototype:heartbeat',
          version: 2,
          navigation: f.inbox.navigation,
          document: f.inbox.nonce,
          counter,
        }),
      );
      expect(f.postMessage.mock.calls.at(-1)?.[0].length).toBeLessThanOrEqual(512);
    }
    stop();
    tick();
    expect(f.postMessage).toHaveBeenCalledTimes(5);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('hidden pauses without resetting the counter; visible resumes', () => {
    const f = fixture();
    tick();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(12_000);
    expect(f.postMessage).toHaveBeenCalledTimes(2);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(JSON.parse(f.postMessage.mock.calls.at(-1)?.[0]).counter).toBe(3);
  });
  it('pagehide permanently stops, including a page restored from the back-forward cache', () => {
    const f = fixture();
    tick();
    window.dispatchEvent(new Event('pagehide'));
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pageshow'));
    vi.advanceTimersByTime(12_000);
    expect(f.postMessage).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each(['hidden', 'different nonce'])(
    'never sends for %s even before its lifecycle event',
    (state) => {
      const f = fixture();
      if (state === 'hidden') vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      if (state === 'different nonce') f.inbox.nonce = crypto.randomUUID();
      f.postMessage.mockClear();
      tick();
      expect(f.postMessage).not.toHaveBeenCalled();
    },
  );
  it('effect resubscription preserves ordering; a counter never overflows', () => {
    const f = fixture();
    tick();
    stop();
    stop = watchPrototypeHeartbeat(f.inbox, f.inbox.nonce ?? '');
    tick();
    expect(JSON.parse(f.postMessage.mock.calls.at(-1)?.[0]).counter).toBe(4);
    f.inbox.counter = Number.MAX_SAFE_INTEGER;
    tick();
    expect(f.postMessage).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
    stop = watchPrototypeHeartbeat(f.inbox, f.inbox.nonce ?? '');
    expect(vi.getTimerCount()).toBe(0);
  });
});
