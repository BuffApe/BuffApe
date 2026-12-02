import { describe, expect, it } from 'vitest';
import { withConsoleSettings } from './console-settings.ts';

const built = {
  apiUrl: 'http://localhost:4300',
  appUrl: 'http://localhost:4302',
  environment: 'production' as const,
};
const answer =
  (body: string, type = 'application/json', status = 200): typeof fetch =>
  async (input) => {
    expect(input).toBe('/console.json');
    return new Response(body, { status, headers: { 'content-type': type } });
  };

describe('the console settings read when it starts', () => {
  it("takes the server's addresses and environment over the build's", async () => {
    const settings = JSON.stringify({
      apiUrl: 'https://shop.example.test',
      appUrl: 'https://app.shop.example.test',
      environment: 'staging',
    });
    expect(await withConsoleSettings(built, answer(settings))).toEqual({
      apiUrl: 'https://shop.example.test',
      appUrl: 'https://app.shop.example.test',
      environment: 'staging',
    });
  });

  it("keeps the build's where there is no file, it isn't JSON, or a value is wrong", async () => {
    // Development: no file, or a single-page server answering with the page itself.
    expect(await withConsoleSettings(built, answer('', 'text/plain', 404))).toEqual(built);
    expect(await withConsoleSettings(built, answer('<!doctype html>', 'text/html'))).toEqual(built);
    expect(await withConsoleSettings(built, answer('{', 'application/json'))).toEqual(built);
    const offline: typeof fetch = async () => {
      throw new TypeError('offline');
    };
    expect(await withConsoleSettings(built, offline)).toEqual(built);
    const wrong = JSON.stringify({ apiUrl: 'javascript:alert(1)', environment: 'live' });
    expect(await withConsoleSettings(built, answer(wrong))).toEqual(built);
    const some = JSON.stringify({ apiUrl: 'https://api.example.test' });
    expect(await withConsoleSettings(built, answer(some))).toEqual({
      ...built,
      apiUrl: 'https://api.example.test',
    });
  });

  it('reads them under the root of a prototype export served under another path', async () => {
    globalThis.__APE_EXPORT__ = '/s/abc/';
    try {
      const asked: unknown[] = [];
      const fetcher: typeof fetch = async (input) => {
        asked.push(input);
        return new Response('', { status: 404 });
      };
      expect(await withConsoleSettings(built, fetcher)).toEqual(built);
      expect(asked).toEqual(['/s/abc/console.json']);
    } finally {
      globalThis.__APE_EXPORT__ = undefined;
    }
  });
});
