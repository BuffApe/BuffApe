// The catalog a product trusts (EXTENSIONS.md, "The catalog"): `catalog` in buffcore.config.ts,
// else the distribution's. It is fetched with no account and no credentials, and a fetched copy is
// used only once its signature checks; it then replaces the copy held in `.ape/catalog/` (which git
// ignores) unless it was signed before that copy. When the host can't be reached, the copy held is
// used, and the command says so with its date; with none held, it is refused.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ProductConfig } from '@buffcore/config';
import { type Catalog, CatalogRefused, type SignedCatalog, verifyCatalog } from './catalog.ts';

/** Where a catalog is served, and the public key it is signed with. */
export interface CatalogSource {
  url: string;
  key: string;
}

/**
 * The distribution's catalog: none yet (its key is made offline). Until it exists, a
 * product names one in buffcore.config.ts.
 */
export const DISTRIBUTION_CATALOG: CatalogSource | undefined = undefined;

/** The catalog a product trusts; refused, naming the setting, when there is none. */
export function catalogSource(product: Pick<ProductConfig, 'catalog'>): CatalogSource {
  const source = product.catalog ?? DISTRIBUTION_CATALOG;
  if (!source)
    throw new CatalogRefused(
      "Extensions from outside the repository come only from a signed catalog, and the distribution has none yet: name one in buffcore.config.ts, catalog: { url: 'https://…', key: 'ed25519:…' } (EXTENSIONS.md, \"The catalog\").",
    );
  return source;
}

/** A catalog's text from its host: injected, so tests use no network. Throws when it can't be had. */
export type FetchCatalog = (url: string) => Promise<string>;

/** Plain HTTPS: no account, no cookies, no credentials. */
export const fetchCatalog: FetchCatalog = async (url) => {
  const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`it answered ${response.status}`);
  return response.text();
};

/** The catalog as trusted: where it came from, when it was signed, and whether it is the copy held. */
export interface TrustedCatalog {
  catalog: Catalog;
  url: string;
  signedAt: string;
  /** The host couldn't be reached, so this is the copy fetched before. */
  held: boolean;
}

export interface CatalogDeps {
  fetch?: FetchCatalog;
  log?: (line: string) => void;
}

/** The copy held for a key: one file per key, so two catalogs never mix. */
const heldFile = (root: string, key: string) =>
  join(
    root,
    '.ape',
    'catalog',
    `${createHash('sha256').update(key).digest('hex').slice(0, 16)}.json`,
  );

/** The copy held, if there is one and it still checks against the key. */
function readHeld(root: string, key: string): Catalog | undefined {
  const file = heldFile(root, key);
  if (!existsSync(file)) return undefined;
  try {
    return verifyCatalog(JSON.parse(readFileSync(file, 'utf8')) as SignedCatalog, key);
  } catch {
    return undefined;
  }
}

/** Fetch the product's catalog and check it, or fall back to the copy held. */
export async function trustedCatalog(
  root: string,
  source: CatalogSource,
  deps: CatalogDeps = {},
): Promise<TrustedCatalog> {
  const { fetch = fetchCatalog, log = console.log } = deps;
  const { url, key } = source;
  const held = readHeld(root, key);
  let text: string;
  try {
    text = await fetch(url);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    if (!held)
      throw new CatalogRefused(
        `The catalog at ${url} can't be reached (${why}) and no copy of it is held here: try again when it answers.`,
      );
    log(
      `The catalog at ${url} can't be reached: using the copy fetched before, signed ${held.signedAt}.`,
    );
    return { catalog: held, url, signedAt: held.signedAt, held: true };
  }
  let file: SignedCatalog;
  try {
    file = JSON.parse(text) as SignedCatalog;
  } catch {
    throw new CatalogRefused(
      `${url} did not serve a signed catalog (JSON with "body" and "signature").`,
    );
  }
  const catalog = verifyCatalog(file, key);
  if (held && Date.parse(catalog.signedAt) < Date.parse(held.signedAt))
    throw new CatalogRefused(
      `${url} served a catalog signed ${catalog.signedAt}, before the copy held here (signed ${held.signedAt}): an older catalog is refused.`,
    );
  const path = heldFile(root, key);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return { catalog, url, signedAt: catalog.signedAt, held: false };
}
