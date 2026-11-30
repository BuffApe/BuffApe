// Where a provider's sign-in opens and comes back to: the web page itself, a phone's sign-in
// browser (expo-web-browser, faked), and nowhere in Node.
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as native from './browser.native.ts';
import * as fallback from './browser.ts';
import * as web from './browser.web.ts';

const session = vi.hoisted(() => ({
  answer: { type: 'success', url: 'test://?signin=abc' } as { type: string; url?: string },
  opened: [] as [string, string][],
}));
vi.mock('expo-web-browser', () => ({
  openAuthSessionAsync: async (url: string, back: string) => {
    session.opened.push([url, back]);
    return session.answer;
  },
}));

afterEach(() => window.history.replaceState(null, '', '/'));

describe('a provider’s sign-in on the web', () => {
  it('comes back to the web app, and reads a failure once, leaving the rest of the address', () => {
    expect(web.returnAddress('test')).toBe(window.location.origin);
    expect(web.takeReturnError()).toBeNull();
    window.history.replaceState(null, '', '/?error=unavailable&tab=2');
    expect(web.takeReturnError()).toBe('unavailable');
    expect(window.location.search).toBe('?tab=2');
    expect(web.takeReturnError()).toBeNull();
  });

  it('leaves the page for the provider', () => {
    const assign = vi.fn();
    const real = window.location;
    Object.defineProperty(window, 'location', { value: { ...real, assign }, configurable: true });
    try {
      void web.openSignIn('http://api.test/v1/sign-in/apple/start?to=x', 'x');
      expect(assign).toHaveBeenCalledWith('http://api.test/v1/sign-in/apple/start?to=x');
    } finally {
      Object.defineProperty(window, 'location', { value: real, configurable: true });
    }
  });
});

describe('a provider’s sign-in on a phone', () => {
  it('opens the sign-in browser and comes back to the app’s own link', async () => {
    expect(native.returnAddress('playground')).toBe('playground://');
    expect(await native.openSignIn('http://api.test/start', 'playground://')).toBe(
      'test://?signin=abc',
    );
    expect(session.opened).toEqual([['http://api.test/start', 'playground://']]);
    session.answer = { type: 'cancel' };
    expect(await native.openSignIn('http://api.test/start', 'playground://')).toBeNull();
    expect(native.takeReturnError()).toBeNull();
  });
});

describe('a provider’s sign-in where there is no browser', () => {
  it('has none to open', async () => {
    expect(fallback.returnAddress('test')).toBe('test://');
    expect(fallback.takeReturnError()).toBeNull();
    await expect(fallback.openSignIn('u', 'b')).rejects.toThrow(/No browser/);
  });
});
