import { isIP } from 'node:net';
import { createI18n } from '@buffcore/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ADDRESS_REFUSALS,
  AddressRefused,
  addressRefusalKey,
  type ConnectTo,
  connectOptions,
  type Resolver,
  resolveGuarded,
} from './address-guard.ts';

vi.mock('node:dns/promises', () => ({ lookup: vi.fn() }));

// Public examples only; private ranges are built from their numbers (ape check public).
const ip = (...octets: number[]) => octets.join('.');
const PUBLIC4 = '8.8.8.8';
const PUBLIC6 = '2606:4700:4700::1111';
const answer = (address: string) => ({ address, family: isIP(address) });
const answering =
  (...addresses: string[]): Resolver =>
  async () =>
    addresses.map(answer);
const reasonOf = async (
  host: string,
  options: Partial<Parameters<typeof resolveGuarded>[2]> = {},
  port = 993,
) =>
  resolveGuarded(host, port, { resolver: answering(PUBLIC4), ports: [993], ...options }).then(
    () => 'passed',
    (error: unknown) => (error instanceof AddressRefused ? error.reason : `other: ${error}`),
  );
const resolvesTo = (address: string) =>
  resolveGuarded('mail.example.com', 993, { resolver: answering(address), ports: [993] }).then(
    () => 'passed',
    (error: unknown) => (error instanceof AddressRefused ? error.reason : `other: ${error}`),
  );

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('address ranges (rows 1 to 11): an address the resolver gives', () => {
  const refused: Record<string, string[]> = {
    'row 1 loopback': ['127.0.0.1', '127.255.255.255', '::1'],
    'row 2 private': [
      ip(10, 0, 0, 0),
      ip(10, 255, 255, 255),
      ip(172, 16, 0, 0),
      ip(172, 31, 255, 255),
      ip(192, 168, 0, 0),
      ip(192, 168, 255, 255),
    ],
    'row 3 link-local': ['169.254.0.1', '169.254.255.254', 'fe80::1', 'febf::1'],
    'row 4 unique-local': ['fc00::1', 'fd12:3456::1', 'fdff:ffff::1'],
    'row 5 multicast': ['224.0.0.1', '239.255.255.255', 'ff02::1', 'ff0e::1'],
    'row 6 unspecified': ['0.0.0.0', '0.1.2.3', '::'],
    'row 7 broadcast and reserved': ['255.255.255.255', '240.0.0.1', '250.1.1.1'],
    'row 8 carrier-grade NAT': ['100.64.0.0', '100.127.255.255'],
    'row 9 documentation': [
      '192.0.0.9',
      '192.0.2.1',
      '198.18.0.1',
      '198.19.255.255',
      '198.51.100.7',
      '203.0.113.7',
      '192.88.99.1',
      '2001:db8::1',
      '2001:1::1',
      '2001:2::1',
      '2001:10::1',
      '3fff::1',
    ],
    'row 10 metadata': ['169.254.169.254', 'fd00:ec2::254', '100.100.100.200', '168.63.129.16'],
    'row 11 embedded IPv4': [
      '::ffff:8.8.8.8',
      '::ffff:808:808',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '0:0:0:0:0:ffff:808:808',
      '::808:808',
      '::7f00:1',
      '64:ff9b::808:808',
      '64:ff9b::7f00:1',
      '64:ff9b:1::a00:1',
      '2002:808:808::1',
      '2002:7f00:1::1',
      '2001:0:4136:e378:8000:63bf:3fff:fdd2',
    ],
    'row 14 zone id': ['2606:4700:4700::1111%eth0', 'fe80::1%eth0'],
  };
  for (const [row, addresses] of Object.entries(refused)) {
    it(`${row}: every address is private`, async () => {
      for (const address of addresses)
        expect([address, await resolvesTo(address)]).toEqual([address, 'private']);
    });
  }

  it('row 24: public addresses next to the refused ranges pass', async () => {
    for (const address of [
      PUBLIC4,
      '1.1.1.1',
      '100.63.255.255',
      '100.128.0.0',
      '172.15.255.255',
      '172.32.0.0',
      '169.253.255.255',
      '198.17.255.255',
      '198.20.0.0',
      '223.255.255.255',
      PUBLIC6,
      '2a00:1450::1',
      '2001:200::1',
    ])
      expect([address, await resolvesTo(address)]).toEqual([address, 'passed']);
  });
});

it.each([
  '2606:4700:4700::5efe:127.0.0.1',
  '2606:4700:4700::200:5efe:127.0.0.1',
  '2400:1:2:3:0:5EFE:808:808',
  '2a00:1:2:3:200:5efe::',
])('row 11: ISATAP %s is private as a literal and DNS answer', async (address) => {
  expect([await reasonOf(address), await resolvesTo(address)]).toEqual(['private', 'private']);
});

it('row 40: only the listed global unicast IPv6 allocations pass', async () => {
  const permitted = [
    '2001:4860::1',
    '2003::1',
    '2400::1',
    PUBLIC6,
    '2610::1',
    '2620::1',
    '2800::1',
    '2a00::1',
    '2c00::1',
  ];
  const refused = ['2000::1', '3000::1', '3ffe::1', '2003:4000::1', '2610:200::1', '2620:200::1'];
  expect(await Promise.all(permitted.map(resolvesTo))).toEqual(permitted.map(() => 'passed'));
  expect(await Promise.all(refused.map(resolvesTo))).toEqual(refused.map(() => 'private'));
});

describe('names (rows 12 to 17): what a person typed', () => {
  it('row 12: names that mean this machine or the inside are private', async () => {
    for (const host of [
      'localhost',
      'LOCALHOST',
      'app.localhost',
      'printer.local',
      'db.internal',
      'metadata.google.internal',
      'a.b.Internal',
    ])
      expect([host, await reasonOf(host)]).toEqual([host, 'private']);
    expect(await reasonOf('localhost.example')).toBe('passed'); // another name, not a suffix
    expect(await reasonOf('internal.example.com')).toBe('passed');
  });

  it('row 13: numeric spellings are not names', async () => {
    const resolver = vi.fn(answering(PUBLIC4));
    for (const host of [
      '2130706433',
      '017700000001',
      '0x7f000001',
      '0x7f.1',
      '0x7f.0.0.1',
      '127.1',
      '127.0.1',
      '010.0.0.1',
      '1.2.3',
      '1.2.3.4.5',
      '08.8.8.8',
      '8.8.8.08',
      '256.1.1.1',
      'intranet',
      'a.1',
    ])
      expect([host, await reasonOf(host, { resolver })]).toEqual([host, 'name']);
    expect(resolver).not.toHaveBeenCalled();
    expect(await reasonOf('8.8.8.8')).toBe('passed');
  });

  it('row 14: IPv6 zone ids and brackets', async () => {
    for (const host of [
      'fe80::1%eth0',
      '[fe80::1%25eth0]',
      '[example.com]',
      '[8.8.8.8]',
      '[::1',
      '::1]',
      '[nonsense:here]',
    ])
      expect([host, await reasonOf(host)]).toEqual([host, 'name']);
    expect(await reasonOf('[::1]')).toBe('private');
    expect(await reasonOf('::1')).toBe('private');
    expect(await reasonOf('::ffff:127.0.0.1')).toBe('private');
    expect(await reasonOf(`[${PUBLIC6}]`)).toBe('passed');
  });

  it('row 15: case, spaces, a trailing dot and odd characters', async () => {
    const to = await resolveGuarded('  Mail.Example.COM  ', 993, {
      resolver: answering(PUBLIC4),
      ports: [993],
    });
    expect(to).toMatchObject({ servername: 'mail.example.com', hostHeader: 'mail.example.com' });
    for (const host of [
      'localhost.',
      'mail.example.com.',
      '.mail.example.com',
      'mail..example.com',
      'mail example.com',
      'user@mail.example.com',
      'mail.example.com/path',
      'mail.example.com:993',
      'mail.example.com%00',
      'mail.%6Cocalhost',
      'mail\\.example.com',
      'mail_host.example.com',
      '-mail.example.com',
      'mail-.example.com',
      `${'a'.repeat(64)}.example.com`,
      'http://mail.example.com',
      'ma\u0000il.example.com',
      'kKa.example.com', // the Kelvin sign lower-cases to a plain k
    ])
      expect([host, await reasonOf(host)]).toEqual([host, 'name']);
    expect(await reasonOf('mail.example.com\n')).toBe('passed'); // trimmed, as typed into a form
  });

  it('row 16: empty, very long and not a string', async () => {
    for (const host of [
      '',
      '   ',
      `${'a.'.repeat(130)}com`,
      `${'a'.repeat(250)}.com`,
      7,
      null,
      undefined,
      {},
    ])
      expect([String(host).slice(0, 8), await reasonOf(host as string)]).toEqual([
        String(host).slice(0, 8),
        'name',
      ]);
    expect(await reasonOf(`${'a'.repeat(60)}.${'b'.repeat(60)}.${'c'.repeat(60)}.com`)).toBe(
      'passed',
    );
  });

  it('row 17: raw non-ASCII and punycode look-alikes', async () => {
    for (const host of [
      'bücher.example',
      'ｌｏｃａｌｈｏｓｔ',
      'ｌｏｃａｌｈｏｓｔ.example',
      'lоcalhost.example', // a Cyrillic o
      'xn--mi7cdqncpe6aj.example', // punycode made from full-width localhost: does not decode
      'xn--zz.example',
      'xn--.example',
      'mail.xn--a',
    ])
      expect([host, await reasonOf(host)]).toEqual([host, 'name']);
    expect(await reasonOf('xn--bcher-kva.example')).toBe('passed');
  });
});

describe('the answer (rows 18 to 22)', () => {
  it('row 18: one private address among public ones refuses, in either order', async () => {
    for (const mix of [
      [PUBLIC4, '127.0.0.1'],
      ['127.0.0.1', PUBLIC4],
      [PUBLIC6, ip(10, 1, 2, 3), PUBLIC4],
      [PUBLIC4, '::ffff:8.8.8.8'],
    ])
      expect([mix, await reasonOf('x.example', { resolver: answering(...mix) })]).toEqual([
        mix,
        'private',
      ]);
  });

  it.each([16, 17])(
    'row 18: a private answer at index %i refuses the whole answer',
    async (index) => {
      const publicAnswers = Array<string>(index).fill(PUBLIC4);
      expect(await reasonOf('x.example', { resolver: answering(...publicAnswers, PUBLIC6) })).toBe(
        'passed',
      );
      expect(
        await reasonOf('x.example', { resolver: answering(...publicAnswers, '127.0.0.1') }),
      ).toBe('private');
    },
  );

  it('row 19: a public-looking name that resolves privately is refused', async () => {
    expect(await reasonOf('127.0.0.1.example.com', { resolver: answering('127.0.0.1') })).toBe(
      'private',
    );
    expect(await reasonOf('mail.example.com', { resolver: answering('169.254.169.254') })).toBe(
      'private',
    );
  });

  it('row 20: nothing, or something that is not an address, is unresolved', async () => {
    for (const resolver of [
      answering(),
      answering('not-an-address'),
      answering('8.8.8.8 '),
      answering(''),
      (async () => undefined) as unknown as Resolver,
      (async () => 'nope') as unknown as Resolver,
      (async () => [null]) as unknown as Resolver,
      (async () => [{ address: 7 }]) as unknown as Resolver,
    ])
      expect(await reasonOf('mail.example.com', { resolver })).toBe('unresolved');
  });

  it.each([0, 1])('row 20: a missing DNS slot at index %i is unresolved', async (index) => {
    const entries = new Array<ReturnType<typeof answer>>(2);
    entries[1 - index] = answer(PUBLIC4);
    expect(await reasonOf('mail.example.com', { resolver: async () => entries })).toBe(
      'unresolved',
    );
  });

  it.each([
    ['a primitive', PUBLIC4],
    ['a non-string address', { address: 8, family: 4 }],
    ['a missing family', { address: PUBLIC4 }],
    ['a string family', { address: PUBLIC4, family: '4' }],
    ['a mismatched family', { address: PUBLIC4, family: 6 }],
    ['an invalid address and family', { address: 'invalid', family: 0 }],
  ])('row 20: %s in a DNS slot is unresolved', async (_case, entry) => {
    const resolver = (async () => [entry, answer(PUBLIC4)]) as unknown as Resolver;
    expect(await reasonOf('mail.example.com', { resolver })).toBe('unresolved');
  });

  it('row 21: a resolver that throws is unresolved, whatever it said', async () => {
    const sync: Resolver = () => {
      throw new Error('ENOTFOUND secret-marker');
    };
    const later: Resolver = () => Promise.reject(new Error('SERVFAIL secret-marker'));
    for (const resolver of [sync, later]) {
      const error = await resolveGuarded('mail.example.com', 993, { resolver, ports: [993] }).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(AddressRefused);
      expect((error as AddressRefused).reason).toBe('unresolved');
    }
  });

  it.each(['resolver throw', 'resolver rejection', 'throwing address getter'])(
    'row 21: a %s cannot return its own refusal or text',
    async (source) => {
      const original = new AddressRefused('private');
      original.message = 'resolver-text-marker';
      const fail = (): never => {
        throw original;
      };
      const getter = {
        get address() {
          return fail();
        },
        family: 4,
      };
      const resolver: Resolver =
        source === 'throwing address getter'
          ? async () => [getter]
          : source === 'resolver rejection'
            ? async () => fail()
            : fail;
      const error = await resolveGuarded('mail.example.com', 993, { resolver, ports: [993] }).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(AddressRefused);
      expect(error).not.toBe(original);
      expect(error).toMatchObject({ message: 'unresolved', reason: 'unresolved' });
      expect(error).not.toHaveProperty('cause');
    },
  );

  it('row 22: a resolver that hangs is a timeout, and no timer is left', async () => {
    vi.useFakeTimers();
    const hang: Resolver = () => new Promise(() => undefined);
    const pending = resolveGuarded('mail.example.com', 993, {
      resolver: hang,
      ports: [993],
      timeoutMs: 1000,
    }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(999);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(((await pending) as AddressRefused).reason).toBe('timeout');
    expect(vi.getTimerCount()).toBe(0);
    await resolveGuarded('mail.example.com', 993, { resolver: answering(PUBLIC4), ports: [993] });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('row 22: the default limit is 5 seconds, and a late answer changes nothing', async () => {
    vi.useFakeTimers();
    const { promise, resolve } = Promise.withResolvers<Awaited<ReturnType<Resolver>>>();
    const settled = vi.fn();
    void resolveGuarded('mail.example.com', 993, { resolver: () => promise, ports: [993] }).then(
      settled,
      settled,
    );
    await vi.advanceTimersByTimeAsync(4999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledExactlyOnceWith(new AddressRefused('timeout'));
    resolve([answer(PUBLIC4)]);
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toHaveBeenCalledTimes(1);
  });
});

describe('what the caller connects to (rows 23 to 25)', () => {
  it('row 23: the checked IP is returned, and a connector built from it never needs the resolver', async () => {
    const resolver = vi
      .fn<Resolver>()
      .mockResolvedValueOnce([answer(PUBLIC4), answer(PUBLIC6)])
      .mockRejectedValue(new Error('the resolver was asked a second time'));
    const to = await resolveGuarded('Mail.Example.com', 993, { resolver, ports: [993] });
    expect(to).toEqual({
      address: PUBLIC4,
      family: 4,
      port: 993,
      servername: 'mail.example.com',
      hostHeader: 'mail.example.com',
    });
    // A caller that sees only the result: the address and the name, nothing to look up.
    const connected: unknown[] = [];
    const connect = (target: ConnectTo) =>
      connected.push(connectOptions(target), target.hostHeader);
    connect(to);
    expect(connected).toEqual([
      { host: PUBLIC4, port: 993, servername: 'mail.example.com' },
      'mail.example.com',
    ]);
    expect(resolver).toHaveBeenCalledTimes(1);
  });

  it('row 23: a name that answers public first and private after is checked on its first answer only', async () => {
    const resolver = vi
      .fn<Resolver>()
      .mockResolvedValueOnce([answer(PUBLIC4)])
      .mockResolvedValue([answer('127.0.0.1')]);
    const first = await resolveGuarded('rebind.example', 993, { resolver, ports: [993] });
    expect(first.address).toBe(PUBLIC4);
    // a new check is a new lookup, and it sees the private answer: an old result is never reused.
    await expect(
      resolveGuarded('rebind.example', 993, { resolver, ports: [993] }),
    ).rejects.toMatchObject({
      reason: 'private',
    });
  });

  it('row 24: a literal skips the lookup and keeps no servername', async () => {
    const resolver = vi.fn(answering('127.0.0.1'));
    const v4 = await resolveGuarded(PUBLIC4, 25, { resolver, ports: [25] });
    const v6 = await resolveGuarded(`[${PUBLIC6}]`, 25, { resolver, ports: [25] });
    expect(v4).toEqual({ address: PUBLIC4, family: 4, port: 25, hostHeader: PUBLIC4 });
    expect(v6).toEqual({ address: PUBLIC6, family: 6, port: 25, hostHeader: `[${PUBLIC6}]` });
    expect(connectOptions(v6)).toEqual({ host: PUBLIC6, port: 25 });
    expect(resolver).not.toHaveBeenCalled();
    const names = await resolveGuarded('mail.example.com', 25, {
      resolver: answering(PUBLIC6, PUBLIC4),
      ports: [25],
    });
    expect([names.address, names.family]).toEqual([PUBLIC6, 6]);
  });

  it('row 25: a port outside the list, or not a port, is refused before any lookup', async () => {
    const resolver = vi.fn(answering(PUBLIC4));
    for (const port of [0, -1, 65536, 1.5, Number.NaN, '993' as unknown as number, 80, 143])
      expect([
        port,
        await reasonOf('mail.example.com', { resolver, ports: [993, 465] }, port),
      ]).toEqual([port, 'port']);
    expect(resolver).not.toHaveBeenCalled();
    expect(await reasonOf('mail.example.com', { resolver, ports: [993, 465] }, 465)).toBe('passed');
    expect(await reasonOf('mail.example.com', { resolver, ports: [1, 65535] }, 65535)).toBe(
      'passed',
    );
    expect(await reasonOf('mail.example.com', { resolver, ports: [1, 65535] }, 1)).toBe('passed');
    expect(await reasonOf('mail.example.com', { resolver, ports: [0] }, 0)).toBe('port');
  });

  it('row 25: the list is required; a caller that leaves it out (or empties it) gets port, not every port', async () => {
    const resolver = vi.fn(answering(PUBLIC4));
    for (const ports of [undefined, null, [], 993, '993'] as unknown as number[][])
      expect([ports, await reasonOf('mail.example.com', { resolver, ports }, 993)]).toEqual([
        ports,
        'port',
      ]);
    expect(resolver).not.toHaveBeenCalled();
    // @ts-expect-error `ports` is a required option
    await resolveGuarded('mail.example.com', 993, { resolver }).catch(() => undefined);
  });

  it.each(['80', Number.NaN, 0, 65536, 1.5, undefined])(
    'row 25: an invalid list entry (%s) refuses even a listed port',
    async (entry) => {
      const resolver = vi.fn(answering(PUBLIC4));
      const ports = [443, entry] as number[];
      expect(await reasonOf('mail.example.com', { resolver, ports }, 443)).toBe('port');
      expect(resolver).not.toHaveBeenCalled();
    },
  );

  it('row 25: an overridden includes cannot admit a port', async () => {
    const resolver = vi.fn(answering(PUBLIC4));
    const ports = Object.assign([443], { includes: () => true });
    expect(await reasonOf('mail.example.com', { resolver, ports }, 80)).toBe('port');
    expect(resolver).not.toHaveBeenCalled();
  });

  it('row 25: omitted options fail closed before parsing the host', async () => {
    // @ts-expect-error options are required
    await expect(resolveGuarded('localhost', 993)).rejects.toMatchObject({
      name: 'AddressRefused',
      reason: 'unresolved',
    });
    // @ts-expect-error options are required
    await expect(resolveGuarded('mail.example.com', 993)).rejects.toMatchObject({
      name: 'AddressRefused',
      reason: 'unresolved',
    });
  });

  it('row 29: without a resolver the system lookup is used, asking for every address', async () => {
    const { lookup } = await import('node:dns/promises');
    vi.mocked(lookup).mockResolvedValue([{ address: PUBLIC4, family: 4 }] as never);
    const to = await resolveGuarded('mail.example.com', 993, { ports: [993] });
    expect(to.address).toBe(PUBLIC4);
    expect(lookup).toHaveBeenCalledWith('mail.example.com', { all: true, verbatim: true });
  });
});

describe('what a refusal says (rows 26 to 28)', () => {
  it('row 26: never what the resolver said, an address, or the typed host', async () => {
    const marker = 'secret-marker-9f3';
    const failures: Array<[string, Resolver]> = [
      ['mail.example.com', answering('127.0.0.1')],
      [
        'mail.example.com',
        () => Promise.reject(Object.assign(new Error(marker), { code: marker })),
      ],
      ['mail.example.com', answering(marker)],
      ['typed-host-marker.example.com', answering(ip(10, 9, 8, 7))],
    ];
    for (const [host, resolver] of failures) {
      const error = (await resolveGuarded(host, 993, { resolver, ports: [993] }).catch(
        (e: unknown) => e,
      )) as AddressRefused;
      expect(error).toBeInstanceOf(AddressRefused);
      expect(error.message).toBe(error.reason);
      expect(error.cause).toBeUndefined();
      expect(Object.keys(error).sort()).toEqual(['name', 'reason']); // nothing else is kept
      const shown = `${error.stack ?? ''}${JSON.stringify(error)}${String(error)}`;
      for (const secret of [marker, '127.0.0.1', ip(10, 9, 8, 7), 'typed-host-marker'])
        expect(shown).not.toContain(secret);
    }
  });

  it('row 27: each reason has one English and one Spanish sentence, with no markup or arguments', () => {
    const i18n = createI18n({ catalogs: [] });
    expect([...ADDRESS_REFUSALS]).toEqual([
      'private',
      'unresolved',
      'port',
      'name',
      'timeout',
      'scheme',
      'redirects',
    ]);
    for (const locale of ['en', 'es']) {
      const sentences = ADDRESS_REFUSALS.map((reason) => {
        const key = addressRefusalKey(reason);
        const sentence = i18n.t(locale, key);
        expect(sentence, `${locale} ${key}`).toMatch(/^[^.!?\r\n<>{}\d]+\.$/);
        expect(sentence).toBe(sentence.trim());
        if (locale === 'es') expect(sentence).not.toBe(i18n.t('en', key));
        return sentence;
      });
      expect(new Set(sentences).size).toBe(ADDRESS_REFUSALS.length);
    }
  });

  it('row 28: the guard logs nothing', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined),
    );
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    vi.useFakeTimers();
    await reasonOf('localhost');
    await reasonOf('mail.example.com', { resolver: answering('127.0.0.1') });
    const resolver = vi.fn<Resolver>().mockRejectedValue(new Error('resolver-reply-canary'));
    expect(await reasonOf('mail.example.com', { resolver })).toBe('unresolved');
    expect(resolver).toHaveBeenCalledExactlyOnceWith('mail.example.com');
    const timedOut = reasonOf('mail.example.com', { resolver: () => new Promise(() => undefined) });
    await vi.advanceTimersByTimeAsync(5000);
    expect(await timedOut).toBe('timeout');
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(stdout).not.toHaveBeenCalled();
    expect(stderr).not.toHaveBeenCalled();
  });
});
