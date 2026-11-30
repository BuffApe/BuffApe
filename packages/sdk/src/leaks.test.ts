// isPasswordLeaked: only the first 5 characters of the SHA-1 leave; any failure answers false.
import { describe, expect, it } from 'vitest';
import { createClient } from './client.ts';
import { isPasswordLeaked } from './leaks.ts';

// SHA-1 of "password", the published test vector.
const PREFIX = '5BAA6';
const SUFFIX = '1E4C9B93F3F0682250B6CF8331B7EE68FD8';

function clientAnswering(answer: () => Response) {
  const urls: string[] = [];
  const fetch = (async (url: string) => {
    urls.push(url);
    return answer();
  }) as unknown as typeof globalThis.fetch;
  return { client: createClient({ baseUrl: 'http://api', fetch }), urls };
}

const suffixes = (list: string[]) => () => Response.json({ suffixes: list });

describe('isPasswordLeaked', () => {
  it('sends only the hash’s first 5 characters and matches the rest on the device', async () => {
    const { client, urls } = clientAnswering(suffixes(['0'.repeat(35), SUFFIX]));
    expect(await isPasswordLeaked(client, 'password')).toBe(true);
    expect(urls).toEqual([`http://api/v1/sign-in/leaks/${PREFIX}`]);
    expect(await isPasswordLeaked(client, 'a-password-nobody-leaked')).toBe(false);
    expect(urls.join()).not.toContain('password');
  });

  it('answers false when the range has no match or the call fails', async () => {
    expect(await isPasswordLeaked(clientAnswering(suffixes([])).client, 'password')).toBe(false);
    const refused = () => Response.json({ code: 'rate_limited' }, { status: 429 });
    expect(await isPasswordLeaked(clientAnswering(refused).client, 'password')).toBe(false);
    const offline = () => {
      throw new TypeError('Network request failed');
    };
    expect(await isPasswordLeaked(clientAnswering(offline).client, 'password')).toBe(false);
  });
});
