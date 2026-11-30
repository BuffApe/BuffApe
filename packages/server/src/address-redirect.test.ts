import { isIP } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { AddressRefused, type Resolver } from './address-guard.ts';
import { guardRedirect, type RedirectOptions } from './address-redirect.ts';

// Public examples only; private ranges are built from their numbers (ape check public).
const ip = (...octets: number[]) => octets.join('.');
const PUBLIC4 = '8.8.8.8';
const PUBLIC6 = '2606:4700:4700::1111';
const START = 'https://start.example/page';
const PORTS = [80, 443, 8080];
const answer = (address: string) => ({ address, family: isIP(address) });

/** A resolver with an answer per host (a public one for any other), and a record of the asks. */
function dns(answers: Record<string, string[]> = {}) {
  return vi.fn<Resolver>(async (host) => (answers[host] ?? [PUBLIC4]).map(answer));
}
const reasonOf = (
  location: string,
  current: string | URL = START,
  options: Partial<RedirectOptions> = {},
) =>
  guardRedirect(location, current, { resolver: dns(), ports: PORTS, ...options }).then(
    () => 'passed',
    (error: unknown) => (error instanceof AddressRefused ? error.reason : `other: ${error}`),
  );

describe('redirects (rows 30 to 39)', () => {
  it('row 30: omitted options fail closed before reading the target', async () => {
    // @ts-expect-error options are required
    await expect(guardRedirect('/next', START)).rejects.toMatchObject({
      name: 'AddressRefused',
      reason: 'redirects',
    });
  });

  it('row 30: past the hop limit is refused before any lookup', async () => {
    const resolver = dns();
    const asks = (options: Partial<RedirectOptions>) =>
      reasonOf('https://next.example/', START, { resolver, ...options });
    expect(await asks({ followed: 5 })).toBe('redirects');
    expect(await asks({ followed: 6 })).toBe('redirects');
    expect(await asks({ followed: 2, maxRedirects: 2 })).toBe('redirects');
    expect(await asks({ followed: 0, maxRedirects: 0 })).toBe('redirects');
    expect(resolver).not.toHaveBeenCalled();
    expect(await asks({ followed: 4 })).toBe('passed');
    expect(await asks({ followed: 1, maxRedirects: 2 })).toBe('passed');
    expect(await asks({})).toBe('passed');
  });

  it.each([0.5, '1', null, Number.NaN, -1, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    'row 30: invalid hop count and limit (%s) refuse before lookup',
    async (value) => {
      const resolver = dns();
      for (const key of ['followed', 'maxRedirects']) {
        const options = { resolver, [key]: value } as Partial<RedirectOptions>;
        expect(await reasonOf('https://next.example/', START, options), key).toBe('redirects');
      }
      expect(resolver).not.toHaveBeenCalled();
    },
  );

  it('row 30: the largest safe hop count below its limit passes', async () => {
    const max = Number.MAX_SAFE_INTEGER;
    expect(await reasonOf('/a', START, { followed: max - 1, maxRedirects: max })).toBe('passed');
  });

  it('row 31: a redirect to a loopback, private, link-local or metadata IP is private', async () => {
    for (const host of [
      '127.0.0.1',
      '127.8.8.8',
      ip(10, 0, 0, 5),
      ip(172, 16, 4, 4),
      ip(192, 168, 1, 1),
      '169.254.169.254',
      '100.100.100.200',
      '168.63.129.16',
      '0.0.0.0',
      '[::1]',
      '[fd00:ec2::254]',
      '[fe80::1]',
      '[::ffff:7f00:1]',
      '[::ffff:127.0.0.1]',
    ]) {
      expect([host, await reasonOf(`https://${host}/x`)]).toEqual([host, 'private']);
      expect([host, await reasonOf(`//${host}/x`)]).toEqual([host, 'private']);
      expect([host, await reasonOf(`http://${host}:8080/`, 'http://start.example/')]).toEqual([
        host,
        'private',
      ]);
    }
  });

  it.each(['2606:4700:4700::5efe:127.0.0.1', '2606:4700:4700::200:5efe:127.0.0.1'])(
    'row 31: a redirect to ISATAP %s is private',
    async (address) => {
      const resolver = dns();
      expect(await reasonOf(`https://[${address}]/`, START, { resolver })).toBe('private');
      expect(resolver).not.toHaveBeenCalled();
    },
  );

  it('row 32: a name that resolves privately, or both ways, is private', async () => {
    const resolver = dns({
      'inside.example': ['127.0.0.1'],
      'both.example': [PUBLIC4, ip(10, 0, 0, 1)],
      'meta.example': ['169.254.169.254'],
      'mapped.example': ['::ffff:8.8.8.8'],
    });
    for (const host of [
      'inside.example',
      'both.example',
      'meta.example',
      'mapped.example',
      'localhost',
      'x.internal',
    ])
      expect([host, await reasonOf(`https://${host}/`, START, { resolver })]).toEqual([
        host,
        'private',
      ]);
  });

  it('row 33: an odd spelling is refused as written, before the URL parser maps it', async () => {
    for (const host of [
      '2130706433',
      '0x7f.1',
      '0x7f000001',
      '127.1',
      '017700000001',
      '0177.0.0.1',
      '%31%32%37.0.0.1',
      '%38.8.8.8',
      'localhost.',
      'ｌｏｃａｌｈｏｓｔ',
      '[::ffff:127.1]',
    ]) {
      expect([host, await reasonOf(`https://${host}/`)]).toEqual([host, 'name']);
      expect([host, await reasonOf(`//${host}/`)]).toEqual([host, 'name']);
    }
  });

  it('row 34: only http and https', async () => {
    for (const location of [
      'file:///etc/passwd',
      'ftp://files.example/',
      'javascript:alert(1)',
      'data:text/plain,hi',
      'gopher://start.example/',
      'ws://start.example/',
      'mailto:a@start.example',
      'FILE:///x',
      'start.example:8080/x', // read as a scheme named start.example
    ])
      expect([location, await reasonOf(location, START, { allowHttp: true })]).toEqual([
        location,
        'scheme',
      ]);
    expect(await reasonOf('/a', 'ftp://start.example/')).toBe('scheme'); // a relative hop from ftp
    expect(await reasonOf('https:next.example/')).toBe('name');
    expect(await reasonOf('http:/next.example/', START, { allowHttp: true })).toBe('name');
    expect(await reasonOf('HTTPS://Next.Example/')).toBe('passed');
  });

  it('row 35: https to http is refused unless the caller allows it', async () => {
    expect(await reasonOf('http://next.example/')).toBe('scheme');
    expect(await reasonOf('http://next.example/', new URL(START))).toBe('scheme');
    expect(await reasonOf('http://next.example/', START, { allowHttp: true })).toBe('passed');
    expect(await reasonOf('http://next.example/', 'http://start.example/')).toBe('passed');
    expect(await reasonOf('https://next.example/', 'http://start.example/')).toBe('passed');
    expect(await reasonOf('//next.example/')).toBe('passed'); // inherits https
    const plain = await guardRedirect('//next.example/', 'http://start.example/', {
      resolver: dns(),
      ports: [80],
    });
    expect(plain.url.href).toBe('http://next.example/');
    expect(plain.connectTo.port).toBe(80);
  });

  it('row 35: only the boolean true permits a downgrade', async () => {
    const resolver = dns();
    expect(await reasonOf('http://next.example/', START, { resolver, allowHttp: false })).toBe(
      'scheme',
    );
    expect(
      await reasonOf('http://next.example/', START, {
        resolver,
        allowHttp: 'false' as unknown as boolean,
      }),
    ).toBe('scheme');
    expect(resolver).not.toHaveBeenCalled();
  });

  it('row 36: a relative Location is resolved against the current URL and checked again', async () => {
    const resolver = dns();
    const result = await guardRedirect('../other?x=1#y', 'https://start.example:8443/a/b/c', {
      resolver,
      ports: [8443],
    });
    expect(result.url.href).toBe('https://start.example:8443/a/other?x=1#y');
    expect(result.connectTo).toEqual({
      address: PUBLIC4,
      family: 4,
      port: 8443,
      servername: 'start.example',
      hostHeader: 'start.example:8443',
    });
    expect(resolver).toHaveBeenCalledExactlyOnceWith('start.example');
    // the current host is not trusted: a relative hop from a private current URL is refused
    expect(await reasonOf('/a', 'https://localhost/')).toBe('private');
    expect(await reasonOf('/a', `https://${ip(10, 0, 0, 5)}/`)).toBe('private');
    expect(await reasonOf('/a', 'https://127.1/')).toBe('private');
  });

  it.each([
    ['/a', 'start.example', '/a'],
    ['?x', 'start.example', '/page?x'],
    ['#y', 'start.example', '/page#y'],
    ['//next.example/a', 'next.example', '/a'],
    ['b', 'start.example', '/b'],
  ])(
    'row 36: relative Location %s returns its URL and dial target',
    async (location, host, path) => {
      const resolver = dns({ 'start.example': [PUBLIC4], 'next.example': [PUBLIC6] });
      const { url, connectTo } = await guardRedirect(location, START, { resolver, ports: [443] });
      expect(url.href).toBe(`https://${host}${path}`);
      expect(connectTo).toEqual({
        address: host === 'start.example' ? PUBLIC4 : PUBLIC6,
        family: host === 'start.example' ? 4 : 6,
        port: 443,
        servername: host,
        hostHeader: host,
      });
      expect(resolver).toHaveBeenCalledExactlyOnceWith(host);
    },
  );

  it('row 37: userinfo, backslashes, controls, spaces, no slashes, an empty port, a huge value', async () => {
    for (const location of [
      '',
      '   ',
      'https://user@next.example/',
      'https://@next.example/',
      'https://user:pw@next.example/',
      'https://next.example@127.0.0.1/',
      'https://next.example\\@127.0.0.1/',
      '//next.example\\.evil.example/',
      'https://next.example/a b',
      'https://next.example/a\tb',
      'https://next.example/\u0000',
      'https://next.example/\r\nX-Injected: 1',
      'https://[::1/',
      'https://[next.example]/',
      `https://next.example/${'a'.repeat(4096)}`,
    ])
      expect([location.slice(0, 30), await reasonOf(location)]).toEqual([
        location.slice(0, 30),
        'name',
      ]);
    expect(await reasonOf('https://next.example:/')).toBe('port');
    expect(await reasonOf(7 as unknown as string)).toBe('name');
    expect(await reasonOf('https://next.example/x', 'not a url')).toBe('name');
  });

  it.each([
    ['leading tab', '\thttps://next.example/'],
    ['trailing CRLF', 'https://next.example/\r\n'],
    ['leading space', ' /a'],
    ['trailing space', '/a '],
    ['a non-ASCII control', '/a\u0085b'],
    ['a non-breaking space', '/a\u00a0b'],
  ])('row 37: %s in raw Location refuses before lookup', async (_case, location) => {
    const resolver = dns();
    expect(await reasonOf(location, START, { resolver })).toBe('name');
    expect(resolver).not.toHaveBeenCalled();
  });

  it.each(['/path', 'https://next.example/path'])(
    'row 37: a current URL with userinfo refuses %s',
    async (location) => {
      const resolver = dns();
      const current = 'https://user:pw@start.example/';
      expect(await reasonOf(location, current, { resolver })).toBe('name');
      expect(await reasonOf(location, new URL(current), { resolver })).toBe('name');
      expect(resolver).not.toHaveBeenCalled();
    },
  );

  it('row 38: a port outside the list, or written oddly, is refused', async () => {
    const ports = [443, 8443];
    expect(await reasonOf('https://next.example/', START, { ports })).toBe('passed');
    expect(await reasonOf('https://next.example:8443/', START, { ports })).toBe('passed');
    for (const location of [
      'https://next.example:80/',
      'https://next.example:22/',
      '//next.example:6379/',
    ])
      expect([location, await reasonOf(location, START, { ports })]).toEqual([location, 'port']);
    for (const location of [
      'https://next.example:0443/',
      'https://next.example:0/',
      'https://next.example:99999/',
      'https://next.example:+443/',
      'https://next.example:4x/',
    ])
      expect([location, await reasonOf(location, START, { ports })]).toEqual([location, 'port']);
    expect(await reasonOf('/a', START, { ports })).toBe('passed');
    expect(await reasonOf('/a', 'https://start.example:9999/', { ports })).toBe('port');
    expect(await reasonOf('http://next.example/', 'http://start.example/', { ports })).toBe('port'); // 80
  });

  it('row 39: each hop looks up afresh and returns its own checked IP', async () => {
    const resolver = vi
      .fn<Resolver>()
      .mockResolvedValueOnce([answer(PUBLIC4)])
      .mockResolvedValueOnce([answer(PUBLIC6)])
      .mockResolvedValue([answer('127.0.0.1')]);
    const first = await guardRedirect('https://a.example/1', START, { resolver, ports: [443] });
    const second = await guardRedirect('https://a.example/2', first.url, {
      resolver,
      ports: [443],
      followed: 1,
    });
    expect([first.connectTo.address, second.connectTo.address]).toEqual([PUBLIC4, PUBLIC6]);
    expect([first.connectTo.servername, second.connectTo.servername]).toEqual([
      'a.example',
      'a.example',
    ]);
    // the same name now answers privately: the third hop is refused, whatever came before
    await expect(
      guardRedirect('https://a.example/3', second.url, { resolver, ports: [443], followed: 2 }),
    ).rejects.toMatchObject({
      reason: 'private',
    });
    expect(resolver).toHaveBeenCalledTimes(3);
  });

  it('a redirect to an IP literal passes when public and gives no servername', async () => {
    const result = await guardRedirect(`https://[${PUBLIC6}]:8443/x`, START, {
      resolver: dns(),
      ports: [8443],
    });
    expect(result.connectTo).toEqual({
      address: PUBLIC6,
      family: 6,
      port: 8443,
      hostHeader: `[${PUBLIC6}]:8443`,
    });
    const v4 = await guardRedirect(`https://${PUBLIC4}/x`, START, {
      resolver: dns(),
      ports: [443],
    });
    expect(v4.connectTo).toEqual({ address: PUBLIC4, family: 4, port: 443, hostHeader: PUBLIC4 });
  });
});
