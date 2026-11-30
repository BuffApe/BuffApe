// The signed catalog (W22, EXTENSIONS.md "The catalog"): signing and checking with keys made here,
// what is refused, the copy held when the host can't be reached, and the library's commands. No
// network: the fetch is a fake. No private key is printed or kept: each test makes its own.
import { createPrivateKey, generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  type Catalog,
  CatalogRefused,
  installedProblem,
  keyText,
  pickVersion,
  type SignedCatalog,
  signCatalog,
  verifyCatalog,
} from './commands/extension/catalog.ts';
import { catalogSource, trustedCatalog } from './commands/extension/catalog-cache.ts';
import { keygen, signFile } from './commands/extension/catalog-commands.ts';

const work = mkdtempSync(join(tmpdir(), 'ape-catalog-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));
let made = 0;
const fresh = () => join(work, `case-${made++}`);

/** A key pair made for this test: the private half as PEM, the public as a catalog names it. */
function keys() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
  return { pem, key: keyText(publicKey), privateKey };
}

const INTEGRITY = `sha512-${'A'.repeat(86)}==`;
const version = (more: object = {}) => ({
  buffcore: '>=0.6.0 <0.8.0',
  integrity: INTEGRITY,
  reviewedAt: '2026-10-30T10:00:00Z',
  license: 'MIT',
  ...more,
});

const catalogOf = (signedAt = '2026-11-01T09:00:00Z'): Catalog => ({
  format: 1,
  signedAt,
  extensions: {
    '@acme/box': {
      key: 'box',
      page: 'https://library.example/box',
      versions: {
        '1.0.0': version(),
        '1.1.0': version({ withdrawn: { at: '2026-10-31T00:00:00Z', reason: 'leaks names' } }),
        '1.2.0': version({ buffcore: '>=0.7.0 <0.8.0' }),
        '2.0.0': version({ buffcore: '>=0.9.0 <0.10.0' }),
      },
    },
  },
});

describe('signing and checking a catalog', () => {
  it('verifies what it signed with a key made here, and ignores fields it does not know', () => {
    const { pem, key } = keys();
    const catalog = { ...catalogOf(), library: 'Acme library' } as Catalog;
    const signed = signCatalog(catalog, pem);
    expect(signed.signature).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(verifyCatalog(signed, key)).toEqual(catalog);
    expect(key).toMatch(/^ed25519:[A-Za-z0-9_-]{43}$/);
  });

  it('refuses a changed body, another key, a key that is not one, and a bad shape', () => {
    const { pem, key, privateKey } = keys();
    const signed = signCatalog(catalogOf(), pem);
    const changed = { ...signed, body: signed.body.replace('"MIT"', '"Apache-2.0"') };
    expect(() => verifyCatalog(changed, key)).toThrow(
      `The catalog is not signed by the key the product trusts (${key}).`,
    );
    expect(() => verifyCatalog(signed, keys().key)).toThrow(/not signed by the key/);
    expect(() => verifyCatalog(signed, 'ed25519:short')).toThrow(/isn't an Ed25519 public key/);
    expect(() => verifyCatalog({ body: 1 } as never, key)).toThrow(CatalogRefused);
    // Signed by the right key, but not a catalog: refused all the same.
    const signedAs = (value: unknown): SignedCatalog => {
      const body = JSON.stringify(value);
      const signature = sign(null, Buffer.from(body), privateKey as KeyObject).toString(
        'base64url',
      );
      return { body, signature };
    };
    expect(() => verifyCatalog(signedAs({ ...catalogOf(), format: 2 }), key)).toThrow(
      'The catalog is malformed: format must be 1.',
    );
    const bad = catalogOf();
    (bad.extensions['@acme/box']?.versions['1.0.0'] as { integrity: string }).integrity = 'md5-x';
    expect(() => verifyCatalog(signedAs(bad), key)).toThrow("@acme/box@1.0.0's integrity");
    expect(() => signCatalog({ ...catalogOf(), signedAt: 'later' }, pem)).toThrow(
      'signedAt must be a time',
    );
  });

  it('picks the newest version reviewed on the release, never a withdrawn one', () => {
    const catalog = catalogOf();
    expect(pickVersion(catalog, '@acme/box', '0.7.4').version).toBe('1.2.0');
    expect(pickVersion(catalog, '@acme/box', '0.6.0').version).toBe('1.0.0');
    expect(pickVersion(catalog, '@acme/box', '0.7.4', '1.0.0').version).toBe('1.0.0');
    expect(() => pickVersion(catalog, '@acme/box', '0.7.4', '1.1.0')).toThrow(
      '@acme/box@1.1.0 was withdrawn on 2026-10-31T00:00:00Z: leaks names. Install another version.',
    );
    expect(() => pickVersion(catalog, '@acme/box', '0.7.4', '2.0.0')).toThrow(
      "@acme/box@2.0.0 was reviewed on BuffCore >=0.9.0 <0.10.0, not on this product's 0.7.4.",
    );
    expect(() => pickVersion(catalog, '@acme/box', '0.5.0')).toThrow(
      'No version of @acme/box in the catalog was reviewed on BuffCore 0.5.0.',
    );
    expect(() => pickVersion(catalog, '@acme/none', '0.7.4')).toThrow(
      '@acme/none is not in the catalog.',
    );
  });

  it('names what an installed version gets wrong', () => {
    const catalog = catalogOf();
    const box = { name: '@acme/box', version: '1.0.0' };
    expect(installedProblem(catalog, { ...box, integrity: INTEGRITY, license: 'MIT' })).toBe(
      undefined,
    );
    expect(installedProblem(catalog, { ...box, integrity: 'sha512-other' })).toContain(
      "integrity (sha512-other) is not the catalog's",
    );
    expect(installedProblem(catalog, { ...box, license: 'GPL-3.0' })).toContain(
      "license (GPL-3.0) is not the catalog's (MIT)",
    );
    expect(installedProblem(catalog, { ...box, version: '1.1.0' })).toContain('withdrawn');
    expect(installedProblem(catalog, { ...box, version: '9.9.9' })).toBe(
      '@acme/box@9.9.9 is not in the catalog',
    );
  });
});

describe('the catalog a product trusts', () => {
  it('is the one buffcore.config.ts names; with none, refused naming the setting', () => {
    const named = { url: 'https://library.example/catalog.json', key: keys().key };
    expect(catalogSource({ catalog: named })).toBe(named);
    expect(() => catalogSource({})).toThrow(/name one in buffcore\.config\.ts, catalog:/);
  });

  it('is fetched and checked, then held; an older one is refused; the held copy serves when the host is down', async () => {
    const root = fresh();
    const { pem, key } = keys();
    const url = 'https://library.example/catalog.json';
    const serve = (catalog: Catalog) => async () => JSON.stringify(signCatalog(catalog, pem));
    const log: string[] = [];
    const first = await trustedCatalog(
      root,
      { url, key },
      { fetch: serve(catalogOf()), log: (l) => void log.push(l) },
    );
    expect(first).toMatchObject({ url, signedAt: '2026-11-01T09:00:00Z', held: false });
    expect(readdirSync(join(root, '.ape', 'catalog'))).toHaveLength(1);
    await expect(
      trustedCatalog(root, { url, key }, { fetch: serve(catalogOf('2026-10-01T00:00:00Z')) }),
    ).rejects.toThrow(
      `${url} served a catalog signed 2026-10-01T00:00:00Z, before the copy held here (signed 2026-11-01T09:00:00Z): an older catalog is refused.`,
    );
    const down = async () => {
      throw new Error('getaddrinfo ENOTFOUND library.example');
    };
    const held = await trustedCatalog(
      root,
      { url, key },
      { fetch: down, log: (l) => void log.push(l) },
    );
    expect(held).toMatchObject({ held: true, signedAt: '2026-11-01T09:00:00Z' });
    expect(log).toEqual([
      `The catalog at ${url} can't be reached: using the copy fetched before, signed 2026-11-01T09:00:00Z.`,
    ]);
    await expect(trustedCatalog(fresh(), { url, key }, { fetch: down })).rejects.toThrow(
      `The catalog at ${url} can't be reached (getaddrinfo ENOTFOUND library.example) and no copy of it is held here`,
    );
    // Another key's copy is never read as this key's.
    await expect(trustedCatalog(root, { url, key: keys().key }, { fetch: down })).rejects.toThrow(
      'no copy of it is held here',
    );
    await expect(
      trustedCatalog(root, { url, key }, { fetch: async () => '<html>' }),
    ).rejects.toThrow('did not serve a signed catalog');
  });
});

describe('ape catalog keygen and sign', () => {
  it('writes a private key once and never over a file, and prints only the public key', () => {
    const out = join(work, `key-${made++}.pem`);
    const said: string[] = [];
    const key = keygen(out, (line) => void said.push(line));
    const pem = readFileSync(out, 'utf8');
    const parsed = createPrivateKey(pem);
    expect([parsed.type, parsed.asymmetricKeyType]).toEqual(['private', 'ed25519']);
    // Not a line of the key reaches what it says.
    const body = pem.split('\n').filter((line) => line && !line.startsWith('-----'));
    for (const line of body) expect(said.join('\n')).not.toContain(line);
    expect(said.at(-1)).toBe(`Its public key, a catalog's key: ${key}`);
    expect(() => keygen(out, () => {})).toThrow(`${out} exists: keygen never writes over a file.`);
    expect(readFileSync(out, 'utf8')).toBe(pem);
    expect(verifyCatalog(signCatalog(catalogOf(), pem), key).format).toBe(1);
  });

  it('signs a catalog file as signed now, to a file or to stdout', () => {
    const { pem, key } = keys();
    const keyFile = join(work, `sign-${made++}.pem`);
    const file = join(work, `catalog-${made++}.json`);
    writeFileSync(keyFile, pem);
    const { signedAt: _, ...unsigned } = catalogOf();
    writeFileSync(file, JSON.stringify(unsigned));
    const out = join(work, `signed-${made++}.json`);
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    const now = new Date('2026-11-01T12:00:00Z');
    signFile(file, { key: keyFile, out }, now);
    const signed = JSON.parse(readFileSync(out, 'utf8')) as SignedCatalog;
    expect(verifyCatalog(signed, key).signedAt).toBe('2026-11-01T12:00:00.000Z');
    expect(stderr).toHaveBeenCalledWith(
      `Signed 1 extension with ${key}, at 2026-11-01T12:00:00.000Z: ${out}.`,
    );
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const text = signFile(file, { key: keyFile }, now);
    expect(stdout).toHaveBeenCalledWith(text);
    stdout.mockRestore();
    stderr.mockRestore();
    expect(existsSync(join(work, 'undefined'))).toBe(false);
  });
});
