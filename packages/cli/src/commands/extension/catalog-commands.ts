// `ape catalog keygen`, `ape catalog sign` (for whoever runs a library, and for the tests) and
// `ape catalog verify`: every installed extension is a folder of the repository, BuffCore's own at
// the product's release, or in the signed catalog at its installed version with a matching
// integrity and not withdrawn (EXTENSIONS.md, "The catalog"). `ape deploy` runs the same check
// before it builds; whoever builds an image elsewhere runs `ape catalog verify` on that commit.
import { createPrivateKey, generateKeyPairSync } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import type { Command } from 'commander';
import { findRoot } from '../../project.ts';
import { requireCompatible, t } from '../compatible.ts';
import { printJson } from '../json.ts';
import { DeployRefused } from '../server/deploy-result.ts';
import { type Catalog, keyText, signCatalog } from './catalog.ts';
import type { CatalogDeps } from './catalog-cache.ts';
import { type ExtensionsCheck, extensionLines, verifyExtensions } from './catalog-installed.ts';

/** Make a key pair: the private key to a new file (PKCS#8 PEM, never over a file); answers the public key. */
export function keygen(out: string, log: (line: string) => void = console.log): string {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
  try {
    writeFileSync(out, pem, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw new Error(`${out} exists: keygen never writes over a file. Name a new one.`);
    throw error;
  }
  const key = keyText(publicKey);
  log(`Wrote the private key to ${out}: keep it offline, out of every repository and log.`);
  log(`Its public key, a catalog's key: ${key}`);
  return key;
}

/** Sign a catalog file with a private key, as signed now: to `out`, or to stdout. */
export function signFile(
  file: string,
  options: { key: string; out?: string },
  now = new Date(),
): string {
  const pem = readFileSync(options.key, 'utf8');
  const catalog = { ...JSON.parse(readFileSync(file, 'utf8')), signedAt: now.toISOString() };
  const text = `${JSON.stringify(signCatalog(catalog as Catalog, pem), null, 2)}\n`;
  const by = keyText(createPrivateKey(pem));
  const listed = Object.keys((catalog as Catalog).extensions).length;
  if (!options.out) process.stdout.write(text);
  else writeFileSync(options.out, text);
  const line = `Signed ${listed} extension${listed === 1 ? '' : 's'} with ${by}, at ${catalog.signedAt}${options.out ? `: ${options.out}` : ''}.`;
  console.error(line);
  return text;
}

/** Review all requested folders before even opening the signing key or the output file. */
export async function reviewAndSign(
  file: string,
  options: { key: string; out?: string; check?: string[] },
): Promise<string> {
  for (const dir of options.check ?? []) await requireCompatible(dir);
  return signFile(file, options);
}

/** For `ape deploy`, before it builds: say what was checked, and refuse when anything is. */
export async function refuseUnreviewed(
  root: string,
  deps: CatalogDeps,
  log: (line: string) => void,
): Promise<void> {
  const check = await verifyExtensions(root, { ...deps, log });
  for (const line of extensionLines(check)) log(line);
  if (!check.ok) throw new DeployRefused(`${check.refused.join('\n')}\nNothing was changed.`);
}

/** `ape catalog verify`: exit 0 when every extension passes, 1 when one is refused, 2 when it couldn't run. */
export async function catalogVerify(
  options: { json?: boolean },
  root?: string,
  deps: CatalogDeps = {},
): Promise<void> {
  if (options.json) return printJson(() => verifyExtensions(root ?? findRoot(), deps));
  const check: ExtensionsCheck = await verifyExtensions(root ?? findRoot(), deps);
  for (const line of extensionLines(check)) console.log(line);
  if (!check.ok) {
    console.error(check.refused.join('\n'));
    process.exitCode = 1;
  }
}

/** `ape catalog …`. */
export function addCatalogCommands(program: Command): void {
  const catalog = program
    .command('catalog')
    .description('The signed catalog outside extensions come from (EXTENSIONS.md)');
  catalog
    .command('keygen')
    .description(
      "Make a library's Ed25519 signing key: the private key to a new file, its public key printed",
    )
    .requiredOption('--out <file>', 'the private key (PKCS#8 PEM); never written over')
    .action((options: { out: string }) => void keygen(options.out));
  catalog
    .command('sign <catalog.json>')
    .description("Sign a catalog with a library's private key, as signed now")
    .requiredOption('--key <private.pem>', 'the private key (PKCS#8 PEM)')
    .option('--out <file>', 'where to write the signed catalog (default: stdout)')
    .option('--check <dir...>', t('compatible.review'))
    .action(async (file: string, options: { key: string; out?: string; check?: string[] }) => {
      await reviewAndSign(file, options);
    });
  catalog
    .command('verify')
    .description(
      "Check every installed extension: a folder of the repository, BuffCore's at its release, or in the signed catalog with a matching integrity and not withdrawn",
    )
    .option(
      '--json',
      'the result as JSON; exit 0 every one passes, 1 one is refused, 2 could not run',
    )
    .action((options: { json?: boolean }) => catalogVerify(options));
}
