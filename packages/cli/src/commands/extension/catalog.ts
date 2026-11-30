// The signed catalog (EXTENSIONS.md, "The catalog"): one JSON document listing the outside
// extensions a library reviewed, by package and exact version, signed with the library's Ed25519
// key. The host serves `{ "body": "<the catalog's JSON>", "signature": "<base64url>" }`; the
// signature is over the body's exact UTF-8 bytes, so no canonical form is needed. `node:crypto`
// only. A private key never passes through here as anything but the PEM text it is read from.
import { createPrivateKey, createPublicKey, type KeyObject, sign, verify } from 'node:crypto';
import { CATALOG_KEY } from '@buffcore/config';
import { inRange } from '@buffcore/server';

/** What a catalog's host serves: `body` is the catalog's JSON, signed as these exact UTF-8 bytes. */
export interface SignedCatalog {
  body: string;
  signature: string; // Ed25519, base64url
}
export interface Catalog {
  format: 1;
  /** When it was signed; a fetched copy older than the one held is refused. */
  signedAt: string;
  /** By package name. */
  extensions: Record<string, CatalogEntry>;
}
export interface CatalogEntry {
  key: string;
  /** Its page in the library, if the host has one. */
  page?: string;
  /** By exact version. */
  versions: Record<string, CatalogVersion>;
}
export interface CatalogVersion {
  /** The BuffCore releases it was reviewed on (a semver range). */
  buffcore: string;
  /** The package tarball's integrity as the lockfile records it (`sha512-…`). */
  integrity: string;
  reviewedAt: string;
  /** Its package.json `license`: an SPDX id, or `LicenseRef-BuffApe-Commercial`. */
  license: string;
  /** A security problem: `ape add` won't install it and `ape deploy` refuses it. */
  withdrawn?: { at: string; reason: string };
}
// Unknown fields are ignored, so a library may say more.

/** A catalog, or an extension, the product may not trust: nothing was installed or deployed. */
export class CatalogRefused extends Error {
  override name = 'CatalogRefused';
}

const refuse = (why: string): never => {
  throw new CatalogRefused(why);
};

/** A catalog's public key (`ed25519:` and its 32 bytes, base64url) as a key `verify` takes. */
export function catalogKey(key: string): KeyObject {
  if (!CATALOG_KEY.test(key))
    refuse(`The catalog's key ${key} isn't an Ed25519 public key ('ed25519:' and 43 characters).`);
  const x = key.slice('ed25519:'.length);
  return createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' });
}

/** The public half of a key, as a catalog's `key` names it. */
export function keyText(key: KeyObject): string {
  const publicKey = key.type === 'private' ? createPublicKey(key) : key;
  return `ed25519:${publicKey.export({ format: 'jwk' }).x}`;
}

/** Sign a catalog with the library's private key (PKCS#8 PEM). */
export function signCatalog(catalog: Catalog, privateKeyPem: string): SignedCatalog {
  shapeProblem(catalog);
  const key = createPrivateKey(privateKeyPem);
  if (key.asymmetricKeyType !== 'ed25519') refuse('The signing key must be an Ed25519 key.');
  const body = JSON.stringify(catalog, null, 2);
  return { body, signature: sign(null, Buffer.from(body, 'utf8'), key).toString('base64url') };
}

/** The catalog a signed file holds, once its signature, key and shape are checked; throws otherwise. */
export function verifyCatalog(file: SignedCatalog, key: string): Catalog {
  const publicKey = catalogKey(key);
  if (typeof file?.body !== 'string' || typeof file.signature !== 'string')
    refuse('The catalog is not a signed catalog ({ "body", "signature" }).');
  const signed = verify(
    null,
    Buffer.from(file.body, 'utf8'),
    publicKey,
    Buffer.from(file.signature, 'base64url'),
  );
  if (!signed) refuse(`The catalog is not signed by the key the product trusts (${key}).`);
  let catalog: Catalog;
  try {
    catalog = JSON.parse(file.body) as Catalog;
  } catch {
    return refuse("The catalog's body is not JSON.");
  }
  shapeProblem(catalog);
  return catalog;
}

const isDate = (value: unknown) => typeof value === 'string' && !Number.isNaN(Date.parse(value));
const isRange = (value: unknown) => {
  if (typeof value !== 'string') return false;
  try {
    inRange('0.0.0', value);
    return true;
  } catch {
    return false;
  }
};

/** Throws, naming the first thing that isn't a catalog's. */
function shapeProblem(catalog: Catalog): void {
  const bad = (what: string) => refuse(`The catalog is malformed: ${what}.`);
  if (catalog?.format !== 1) bad('format must be 1');
  if (!isDate(catalog.signedAt)) bad('signedAt must be a time');
  if (!catalog.extensions || typeof catalog.extensions !== 'object') bad('extensions is missing');
  for (const [name, entry] of Object.entries(catalog.extensions)) {
    if (typeof entry?.key !== 'string' || !entry.versions || typeof entry.versions !== 'object')
      bad(`${name} needs its key and versions`);
    for (const [version, v] of Object.entries(entry.versions)) {
      const at = `${name}@${version}`;
      if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) bad(`${at} is not an exact version`);
      if (!isRange(v?.buffcore)) bad(`${at}'s buffcore is not a version range`);
      if (typeof v.integrity !== 'string' || !/^sha512-[A-Za-z0-9+/]+=*$/.test(v.integrity))
        bad(`${at}'s integrity is not sha512-…`);
      if (!isDate(v.reviewedAt)) bad(`${at}'s reviewedAt must be a time`);
      if (typeof v.license !== 'string' || !v.license) bad(`${at} names no license`);
      if (v.withdrawn && (!isDate(v.withdrawn.at) || typeof v.withdrawn.reason !== 'string'))
        bad(`${at}'s withdrawn needs at and reason`);
    }
  }
}

/** Newest first, by major, minor and patch. */
const byNewest = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split(/[.-]/, 3).map(Number)) as [number[], number[]];
  const at = [0, 1, 2].find((i) => x[i] !== y[i]);
  return at === undefined ? 0 : (y[at] ?? 0) - (x[at] ?? 0);
};

/**
 * The version `ape add` installs: the one named, or the newest listed whose `buffcore` range
 * holds the product's release; never a withdrawn one. Throws, saying why, when there is none.
 */
export function pickVersion(
  catalog: Catalog,
  name: string,
  release: string,
  named?: string,
): { version: string; listed: CatalogVersion } {
  const entry = catalog.extensions[name];
  if (!entry) return refuse(`${name} is not in the catalog.`);
  const usable = (v: CatalogVersion) => !v.withdrawn && inRange(release, v.buffcore);
  if (named) {
    const listed = entry.versions[named];
    if (!listed) return refuse(`${name}@${named} is not in the catalog.`);
    if (listed.withdrawn)
      refuse(`${withdrawnLine(name, named, listed.withdrawn)}. Install another version.`);
    if (!inRange(release, listed.buffcore))
      refuse(
        `${name}@${named} was reviewed on BuffCore ${listed.buffcore}, not on this product's ${release}.`,
      );
    return { version: named, listed };
  }
  const [version] = Object.keys(entry.versions)
    .filter((v) => usable(entry.versions[v] as CatalogVersion))
    .sort(byNewest);
  if (!version)
    return refuse(`No version of ${name} in the catalog was reviewed on BuffCore ${release}.`);
  return { version, listed: entry.versions[version] as CatalogVersion };
}

const withdrawnLine = (name: string, version: string, w: { at: string; reason: string }) =>
  `${name}@${version} was withdrawn on ${w.at}: ${w.reason}`;

/**
 * What is wrong with an installed version against the catalog, or nothing: listed, not withdrawn,
 * and (each when given) the lockfile's integrity and package.json's `license` as listed.
 */
export function installedProblem(
  catalog: Catalog,
  installed: { name: string; version: string; integrity?: string; license?: string },
): string | undefined {
  const { name, version } = installed;
  const listed = catalog.extensions[name]?.versions[version];
  if (!listed) return `${name}@${version} is not in the catalog`;
  if (listed.withdrawn)
    return `${withdrawnLine(name, version, listed.withdrawn)}; upgrade it or remove it`;
  if ('integrity' in installed && installed.integrity !== listed.integrity)
    return `${name}@${version}'s integrity (${installed.integrity ?? 'none in the lockfile'}) is not the catalog's`;
  if ('license' in installed && installed.license !== listed.license)
    return `${name}@${version}'s license (${installed.license ?? 'none'}) is not the catalog's (${listed.license})`;
  return undefined;
}
