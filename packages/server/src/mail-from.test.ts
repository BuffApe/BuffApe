import { describe, expect, it } from 'vitest';
import {
  cleanFromName,
  domainOfAddress,
  FROM_NAME_MAX,
  fromAddress,
  fromFor,
  fromHeader,
} from './mail-from.ts';

const SERVICE = 'Service <hello@example.test>';

describe('cleanFromName', () => {
  it.each([
    ['Acme', 'Acme'],
    ['  Acme   Bakery \t', 'Acme Bakery'],
    ['Eve\r\nBcc: x@y.z', 'Eve Bcc: x@y.z'],
    ['A\u0000B\u0085C D', 'A B C D'],
    ['Café Müller', 'Café Müller'],
  ])('cleans %j to %j', (name, clean) => {
    expect(cleanFromName(name)).toBe(clean);
  });

  it.each(['', '   ', '\r\n', 'x'.repeat(FROM_NAME_MAX + 1), undefined, 7])(
    'refuses %j',
    (name) => {
      expect(() => cleanFromName(name)).toThrow(/fromName/);
    },
  );

  it('accepts a name of exactly the longest length', () => {
    expect(cleanFromName('x'.repeat(FROM_NAME_MAX))).toHaveLength(FROM_NAME_MAX);
  });
});

describe('fromAddress', () => {
  it('takes the address from `Name <addr>` and from a bare address', () => {
    expect(fromAddress('Test <hello@example.test>')).toBe('hello@example.test');
    expect(fromAddress('"Doe, J" <hello@example.test>')).toBe('hello@example.test');
    expect(fromAddress('hello@example.test')).toBe('hello@example.test');
    expect(fromAddress(' hello@example.test ')).toBe('hello@example.test');
  });
});

describe('fromHeader', () => {
  it('is the service from, unchanged, without a name', () => {
    expect(fromHeader(SERVICE)).toBe(SERVICE);
    expect(fromHeader('hello@example.test')).toBe('hello@example.test');
  });

  it('puts a quoted name before the service address, from either form', () => {
    expect(fromHeader(SERVICE, 'Acme')).toBe('"Acme" <hello@example.test>');
    expect(fromHeader('hello@example.test', 'Acme')).toBe('"Acme" <hello@example.test>');
  });

  it('escapes a comma-and-quote name inside one quoted string', () => {
    expect(fromHeader(SERVICE, 'Acme, "The Best" Co')).toBe(
      '"Acme, \\"The Best\\" Co" <hello@example.test>',
    );
    expect(fromHeader(SERVICE, 'a\\b')).toBe('"a\\\\b" <hello@example.test>');
  });

  it('keeps non-ASCII text as it is, for the provider to encode', () => {
    expect(fromHeader(SERVICE, 'Café Müller')).toBe('"Café Müller" <hello@example.test>');
  });

  it('never lets a name add a header or an address', () => {
    const crlf = fromHeader(SERVICE, 'Eve\r\nBcc: x@y.z');
    expect(crlf).not.toMatch(/[\r\n]/);
    expect(crlf).toBe('"Eve Bcc: x@y.z" <hello@example.test>');
    const close = fromHeader(SERVICE, 'x" <evil@x.com>, "y');
    expect(close).toBe('"x\\" <evil@x.com>, \\"y" <hello@example.test>');
    expect(fromAddress(close)).toBe('hello@example.test');
  });

  it('refuses an empty or over-long name', () => {
    expect(() => fromHeader(SERVICE, ' ')).toThrow('empty');
    expect(() => fromHeader(SERVICE, 'x'.repeat(FROM_NAME_MAX + 1))).toThrow('at most');
  });
});

describe('fromFor', () => {
  it('keeps the service from when the mail has none or names the service address', () => {
    expect(fromFor(SERVICE, undefined)).toBe(SERVICE);
    expect(fromFor(SERVICE, 'HELLO@example.test')).toBe(SERVICE);
    expect(fromFor('hello@example.test', 'hello@example.test')).toBe('hello@example.test');
  });

  it('takes the mail address only on a verified domain, case-insensitively', () => {
    const verified = new Set(['verified.test']);
    expect(fromFor(SERVICE, 'Anna@Verified.TEST', verified)).toBe('Anna@Verified.TEST');
    expect(domainOfAddress('a@B.Test')).toBe('b.test');
  });

  it.each([
    ['another domain', 'x@other.test', new Set(['verified.test'])],
    ['a subdomain', 'x@sub.verified.test', new Set(['verified.test'])],
    ['no domain list', 'x@other.test', undefined],
    ['an empty list', 'x@verified.test', new Set<string>()],
    ['a display name', 'Eve <x@verified.test>', new Set(['verified.test'])],
  ])('refuses %s without echoing the address', (_name, from, verified) => {
    expect(() => fromFor(SERVICE, from, verified)).toThrow(/Email from must be/);
    try {
      fromFor(SERVICE, from, verified);
    } catch (error) {
      expect((error as Error).message).not.toContain('x@');
    }
  });
});
