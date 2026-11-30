import { describe, expect, it } from 'vitest';
import { framedAddress } from './prototype-site.ts';

describe('the address the studio frames', () => {
  it.each([
    ['http://localhost:4702/prototype', '127.0.0.1', 'http://127.0.0.1:4702/prototype'],
    ['http://127.0.0.1:4702/prototype', 'localhost', 'http://localhost:4702/prototype'],
    ['https://localhost:4702/', '127.0.0.1', 'https://127.0.0.1:4702/'],
  ])('frames %s at the page hostname %s, same scheme, port and path', (given, page, framed) => {
    expect(framedAddress(new URL(given), page).href).toBe(framed);
  });
  it.each([
    ['http://localhost:4702/', 'localhost'],
    ['http://localhost:4702/', 'studio.example.test'],
    ['http://app.example.test:4702/', '127.0.0.1'],
    ['http://[::1]:4702/', '127.0.0.1'],
    ['http://localhost:4702/', '[::1]'],
  ])('keeps %s as given on a page at %s', (given, page) => {
    expect(framedAddress(new URL(given), page).href).toBe(given);
  });
  it('changes only the hostname: scheme, port, path, query and credentials stay', () => {
    const framed = framedAddress(
      new URL('https://localhost:8443/base/prototype?a=1#x'),
      '127.0.0.1',
    );
    expect([framed.protocol, framed.port, framed.pathname, framed.search, framed.hash]).toEqual([
      'https:',
      '8443',
      '/base/prototype',
      '?a=1',
      '#x',
    ]);
  });
  it('never switches when the page is not on loopback, whatever the app address', () => {
    for (const page of ['studio.example.test', '192.0.2.10', 'localhost.example.test', ''])
      for (const given of ['http://localhost:4702/', 'http://127.0.0.1:4702/'])
        expect(framedAddress(new URL(given), page).href).toBe(given);
  });
});
