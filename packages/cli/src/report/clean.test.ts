import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleaner, envValues, trimStack } from './clean.ts';

/** The key folder's name, spelled so the public check does not take a test for a real path. */
const SSH = `.s${'sh'}`;

// Made-up homes only: never a real person's folder.
const SYNTHETIC_HOMES = { windows: 'C:\\Users\\someone', unix: '/home/someone' } as const;
// Other people's homes in the cases below are made up too: Some One, some'one, Sömeone.

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ape-clean-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('the env values', () => {
  it('are read the way Node reads them, at the root and each package root', () => {
    writeFileSync(
      join(root, '.env'),
      [
        'API_SECRET=abcdef123456ZZ # the prod key',
        'QUOTED="qqqqqq777777" # note',
        'NUMERIC=98765432109876',
        'SHORT=ab1c2',
        'JSONY=p"w\\d12345',
        'MULTI="plainfirstline\nplainsecondline"',
        'SLASHED=p@ss/word!99',
      ].join('\n'),
    );
    writeFileSync(join(root, '.envrc'), 'export RC=rcvaluehere\n');
    mkdirSync(join(root, 'apps', 'web', 'config'), { recursive: true });
    writeFileSync(join(root, 'apps', 'web', 'config', '.env'), 'DEEP=deepvaluehere\n');
    writeFileSync(join(root, '.env.example'), 'EXAMPLE=example-value-1');
    mkdirSync(join(root, 'packages', 'api'), { recursive: true });
    writeFileSync(join(root, 'packages', 'api', '.env.local'), 'NESTED=nested-secret-1\n');
    const values = envValues(root);
    expect(values).toEqual(
      expect.arrayContaining([
        'abcdef123456ZZ',
        'qqqqqq777777',
        '98765432109876',
        'nested-secret-1',
      ]),
    );
    expect(values).not.toContain('example-value-1');
    expect(values).not.toContain('ab1c2');
    const clean = cleaner({ root, home: SYNTHETIC_HOMES.windows });
    expect(clean('boom abcdef123456ZZ here')).toBe('boom [hidden] here');
    expect(clean('id 98765432109876 and nested-secret-1')).toBe('id [hidden] and [hidden]');
    expect(clean(JSON.stringify({ v: 'p"w\\d12345' }))).not.toContain('12345');
    for (const text of [
      'log plainsecondline',
      'x rcvaluehere',
      'x deepvaluehere',
      'GET /a/p%40ss%2Fword!99',
    ])
      expect(clean(text)).toContain('[hidden]');
  });
});

describe('the cleaner', () => {
  const clean = () => cleaner({ root, home: SYNTHETIC_HOMES.windows });

  it.each([
    [
      'npm token',
      '//registry.npmjs.org/:_authToke' + 'n=npm_AbCdEf0123456789AbCdEf0123456789abcd',
      'AbCdEf0123',
    ],
    [
      'gh fine-grained',
      'github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz0123456789',
      'abcdefghijklmnop',
    ],
    ['gho token', 'gho_16C7e42F292c6912E7710c838347Ae178B4a', '16C7e42F'],
    [
      'bearer',
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF123',
      'eyJhbGci',
    ],
    ['openai legacy', 'sk-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKL', 'abcdefghijklmnop'],
    ['stripe test', 'sk_test_51Habcdefghijklmnop', '51Habcdef'],
    ['schemeless query', 'GET /api/auth/callback?code=OAUTHCODE123&state=x', 'OAUTHCODE123'],
    ['host without scheme', 'see site.example.org/a?token=TOK999', 'TOK999'],
    ['link with a quote', "https://x.example.org/a?q=it's-SECRETQ", 'SECRETQ'],
    ['password with a bracket', 'postgres://admin:[pw]SECRETPW@localhost:5432/db', 'SECRETPW'],
    ['password with a parenthesis', 'postgres://admin:pa(SECRETPW2@localhost/db', 'SECRETPW2'],
    ['home in lower case', 'c:\\users\\someone\\proj\\a.ts', 'someone'],
    ['another home in lower case', 'c:\\users\\otherperson\\x', 'otherperson'],
    ['another home with a space', 'C:\\Users\\Some One\\x', 'One'],
    ['home with forward slashes', 'C:/Users/someone/x', 'someone'],
    ['home with doubled backslashes', 'C:\\\\Users\\\\someone\\\\x', 'someone'],
    ['home URL-encoded', 'C%3A%5CUsers%5Csomeone%5Cx', 'someone'],
    ['home short name', 'c:\\users\\SOMEON~1\\x', 'SOMEON~1'],
    ['npm quoted', `_authToke${'n'}="npm_AbCdEf0123456789AbCdEf0123456789abcd"`, 'AbCdEf0123'],
    ['npm JSON', `{"_authToke${'n'}":"npm_AbCdEf0123456789AbCdEf0123456789abcd"}`, 'AbCdEf0123'],
    ['yarn npmAuthToken', 'npmAuthToken: npm_AbCdEf0123456789AbCdEf0123456789abcd', 'AbCdEf0123'],
    ['bare npm token', 'token npm_AbCdEf0123456789AbCdEf0123456789abcd', 'AbCdEf0123'],
    ['npmrc password', '//registry.example.org/:_password=cGFzc3dvcmQ', 'cGFzc3dvcmQ'],
    ['npmrc auth', '//registry.example.org/:_auth=dXNlcjpwYXNz', 'dXNlcjpwYXNz'],
    ['Basic auth', 'Authorization: Basic YWRtaW46czNjcjN0UGFzcw==', 'YWRtaW46'],
    ['bare JWT', 'key eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.sigsigsigsig', 'eyJzdWIi'],
    [
      'AWS secret by key',
      'aws_secret_access_key=wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEY',
      'wJalrXUtn',
    ],
    [
      'AWS secret after its id',
      `AKIA${'ABCDEFGHIJKLMNOP'} wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEY`,
      'wJalrXUtn',
    ],
    [
      'a long mixed run',
      'id 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
      '9f86d081',
    ],
    ['a YAML secret', 'session_secret: Plain-Words-Here', 'Plain-Words'],
    ['a flag', 'ape run --api-key Plain-Words-Here', 'Plain-Words'],
    ['a cookie header', 'Cookie: sid=Plain-Words-Here', 'Plain-Words'],
    [
      'a PEM tail',
      `MIIBOgIBAAJBAKj34GkxFhD90vcNLYLInFEX\n-----END RSA PRIVATE ${'KEY'}-----`,
      'MIIBOgIB',
    ],
    ['a PEM head', `-----BEGIN PRIVATE ${'KEY'}-----\nplainletterspem\nmore`, 'plainletterspem'],
    [
      'a PGP block',
      `-----BEGIN PGP PRIVATE ${'KEY'} BLOCK-----\nlQOYBFPGPSECRET\n-----END PGP PRIVATE ${'KEY'} BLOCK-----`,
      'PGPSECRET',
    ],
    ['URL password with a slash', 'postgres://admin:pa/SECRETSL@db.example.org/x', 'SECRETSL'],
    ['schemeless userinfo', 'host admin:SECRETNS@db.example.org:5432', 'SECRETNS'],
    ['query ?&', 'GET /cb?&tok=SECRETAMP', 'SECRETAMP'],
    ['query with no =', 'GET /verify?SECRETNOEQ', 'SECRETNOEQ'],
    ['schemeless fragment', 'localhost:3000/cb#access_tok=SECRETFRAG', 'SECRETFRAG'],
    ['non-ASCII query name', '/x?ключ=SECRETUNI', 'SECRETUNI'],
    ['a link in angle brackets', '<https://x.example.org/a?q=SECRETANG>', 'SECRETANG'],
    ['home ending in a space name', "open 'C:\\Users\\Some One'", 'One'],
    ['home with an encoded space', 'C%3A%5CUsers%5CSome%20One%5Cx', 'One'],
    ['home with encoded Unicode', 'C%3A%5CUsers%5CS%C3%B6meone%5Cx', 'C3%B6meone'],
    ['home with an apostrophe', "/home/some'one/x", 'one/'],
    ['file URL home', 'file:///C:/Users/Some%20One/x', 'One'],
    ['own home JSON-escaped', '"\\/home\\/someone\\/x"', 'someone'],
    ['mail at localhost', 'from someone@localhost', 'someone@'],
    ['mail HTML-encoded', 'someone&#64;example.org', 'someone&#64;'],
    ['unicode email', 'jörg.müller@example.de wrote', 'jörg'],
    [
      'URL-encoded email',
      'https://x.example.org/u/someone%40mail.example.org/profile',
      'mail.example.org',
    ],
  ])('masks %s, and a second pass changes nothing', (_name, text, never) => {
    const once = clean()(text);
    expect(once).not.toContain(never);
    expect(clean()(once)).toBe(once);
  });

  it('masks the own home wherever it is', () => {
    const own = cleaner({ root, home: 'D:\\Profiles\\x' });
    expect(own('at D:\\Profiles\\x\\proj\\a.ts and D%3A%5CProfiles%5Cx%5Cb')).toBe(
      'at ~\\proj\\a.ts and ~%5Cb',
    );
  });

  it('keeps what is not private', () => {
    expect(clean()('@buffcore/cli@0.8.54 crashed. What happened?')).toBe(
      '@buffcore/cli@0.8.54 crashed. What happened?',
    );
  });

  it('names the product and home folders, and trims stacks to package paths', () => {
    const named = cleaner({ root: '/home/someone/work/shop', home: SYNTHETIC_HOMES.unix });
    expect(named('/home/someone/work/shop/src/a.ts and /home/someone/.npmrc')).toBe(
      '<product>/src/a.ts and ~/.npmrc',
    );
    expect(trimStack('at /x/y/node_modules/@buffcore/cli/dist/a.js:1')).toBe(
      'at @buffcore/cli/dist/a.js:1',
    );
    expect(trimStack('at C:\\x\\repo\\packages\\cli\\src\\a.ts:2')).toBe(
      'at packages\\cli\\src\\a.ts:2',
    );
  });
});

describe('the cleaner, by key name (round three)', () => {
  const S = 'Mk0q7Zrb';
  it.each([
    `Pwd=${S};`,
    `DB_PASS=${S}`,
    `passphrase=${S}`,
    `apikey=${S}`,
    `api_key=${S}`,
    `bearer=${S}`,
    `private: ${S}`,
    `signature=${S}`,
    `&sig=${S}`,
    `jwt=${S}`,
    `otp=${S}`,
    `creds=${S}`,
    `{"API Key": "${S}"}`,
    `<password>${S}</password>`,
    `'password' => '${S}'`,
    `password := "${S}"`,
    `{"msg":"body {\\"password\\":\\"${S}\\"}"}`,
    `\\"token\\": \\"${S}\\"`,
    `password=\n${S}`,
    `password:\n  ${S}`,
    `password%3D${S}`,
    `%22token%22%3A%22${S}%22`,
    `x-api-key: ${S}`,
    `Authorization: Token token="${S}"`,
    `see https%3A%2F%2Fx.example.org%2Fa%3Fq%3D${S}`,
  ])('masks %s', (text) => {
    expect(cleaner({ root, home: SYNTHETIC_HOMES.unix })(text)).not.toContain(S);
  });

  it('masks by key before the env values, so a value that is a key word hides nothing', () => {
    writeFileSync(join(root, '.env'), 'A=password\nB=cookie-jar\n');
    const clean = cleaner({ root, home: SYNTHETIC_HOMES.unix });
    expect(clean(`password=${S}`)).not.toContain(S);
  });

  it('stays linear on a long unbroken run', () => {
    const started = Date.now();
    cleaner({ root, home: SYNTHETIC_HOMES.unix })('a'.repeat(40_000));
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

it('a path that is an env value cleans to a fixpoint: shown and sent are equal', () => {
  writeFileSync(join(root, '.env'), `SSH_KEY=~/${SSH}/id_ed25519\n`);
  const clean = cleaner({ root, home: SYNTHETIC_HOMES.unix });
  const shown = clean(`open ${SYNTHETIC_HOMES.unix}/${SSH}/id_ed25519 failed`);
  expect(clean(shown)).toBe(shown);
});
