import { describe, expect, it } from 'vitest';
import { type SignInput, signingKey, signV4 } from './ses-sigv4.ts';

/** AWS's published example credentials and clock (the SigV4 documentation and its test suite). */
const base = {
  method: 'GET',
  accessKeyId: 'AKIDEXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
  region: 'us-east-1',
  service: 'service',
  now: new Date('2015-08-30T12:36:00Z'),
} as const;

const auth = (signed: string, signature: string, service = 'service') =>
  `AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/${service}/aws4_request, SignedHeaders=${signed}, Signature=${signature}`;

describe('signingKey', () => {
  it("matches AWS's published derived key", () => {
    expect(
      signingKey(
        'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
        '20150830',
        'us-east-1',
        'iam',
      ).toString('hex'),
    ).toBe('c4afb1cc5771d871763a393e44b703571b55cc28424d1a5e86da6ed3c154a4b9');
  });
});

describe('signV4 against the AWS test suite', () => {
  const cases: [string, SignInput, string, string][] = [
    [
      'get-vanilla',
      { ...base, url: 'https://example.amazonaws.com/' },
      'host;x-amz-date',
      '5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31',
    ],
    [
      'post-vanilla',
      { ...base, method: 'POST', url: 'https://example.amazonaws.com/' },
      'host;x-amz-date',
      '5da7c1a2acd57cee7505fc6676e4e544621c30862966e37dddb68e92efbe5d6b',
    ],
    [
      'get-vanilla-query-order-key-case',
      { ...base, url: 'https://example.amazonaws.com/?Param2=value2&Param1=value1' },
      'host;x-amz-date',
      'b97d918cfa904a5beff61c982a1b6f458b799221646efd99d3219ec94cdf2500',
    ],
    [
      'post-x-www-form-urlencoded',
      {
        ...base,
        method: 'POST',
        url: 'https://example.amazonaws.com/',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'Param1=value1',
      },
      'content-type;host;x-amz-date',
      'ff11897932ad3f4e8b18135d722051e5ac45fc38421b1da7b9d196a0fe09473a',
    ],
  ];

  it.each(cases)('%s', (_name, input, signed, signature) => {
    expect(signV4(input)).toEqual({
      'x-amz-date': '20150830T123600Z',
      authorization: auth(signed, signature),
    });
  });

  it("matches the documentation's IAM ListUsers example", () => {
    expect(
      signV4({
        ...base,
        service: 'iam',
        url: 'https://iam.amazonaws.com/?Action=ListUsers&Version=2010-05-08',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
      }),
    ).toEqual({
      'x-amz-date': '20150830T123600Z',
      authorization: auth(
        'content-type;host;x-amz-date',
        '5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7',
        'iam',
      ),
    });
  });
});

describe('signV4 limits', () => {
  it('encodes a query value as RFC 3986, so a token with symbols signs consistently', () => {
    const a = signV4({ ...base, url: 'https://example.amazonaws.com/?T=a%2Fb%3D%21' });
    const b = signV4({ ...base, url: 'https://example.amazonaws.com/?T=a/b=!' });
    expect(a).toEqual(b);
  });

  it('refuses a path that is not plain, and any scheme but https', () => {
    expect(() => signV4({ ...base, url: 'https://example.amazonaws.com/a%20b' })).toThrow(/plain/);
    expect(() => signV4({ ...base, url: 'http://example.amazonaws.com/' })).toThrow(/https/);
  });

  it('never puts the secret in what it returns', () => {
    const out = JSON.stringify(signV4({ ...base, url: 'https://example.amazonaws.com/' }));
    expect(out).not.toContain(base.secretAccessKey);
  });
});
