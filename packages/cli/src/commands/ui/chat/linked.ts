import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isBuffcoreCheckout } from '../../link.ts';

export const LINKED_SECRETS = [
  '**/.env*',
  '**/.secrets/**',
  '**/*.pem',
  '**/*.key',
  '**/*.p12',
  '**/*.pfx',
  '**/id_rsa*',
  '**/id_ed25519*',
  '**/*.dump',
  '**/*.db',
  '**/*.sqlite',
  '**/.git/**',
];

const network = (path: string) => /^[\\/]{2}/.test(path);
const unsafe = (path: string) => /[%!"<>\r\n*?[\]{}]/.test(path);

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function inside(root: string, path: string): boolean {
  const child = relative(root, path);
  return child !== '' && child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child);
}

function packageCheckout(product: string, name: string, spec: unknown): string | undefined {
  if (typeof spec !== 'string' || !spec.startsWith('link:') || spec.length === 5) return;
  const path = spec.slice(5);
  if (network(path) || unsafe(path)) return;
  const absolute = resolve(product, path);
  if (network(absolute)) return;
  const folder = realpathSync.native(absolute);
  if (network(folder) || unsafe(folder)) return;
  if (!statSync(folder).isDirectory()) return;
  const pkg = object(JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')));
  if (pkg.name !== name) return;
  for (let checkout = dirname(folder); ; checkout = dirname(checkout)) {
    if (isBuffcoreCheckout(checkout)) {
      const packages = realpathSync.native(join(checkout, 'packages'));
      // A junction must not turn a checkout's packages grant into access elsewhere.
      if (!inside(checkout, packages) || !inside(packages, folder)) return;
      return packages;
    }
    if (dirname(checkout) === checkout) return;
  }
}

/** Read only package manifests; an incomplete or mixed-checkout override grants nothing. */
export function linkedPackages(product: string): string | undefined {
  try {
    if (network(product)) return;
    const root = realpathSync.native(product);
    if (network(root)) return;
    const pkg = object(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')));
    const overrides = object(object(pkg.pnpm).overrides);
    const links = Object.entries(overrides).filter(([name]) => name.startsWith('@buffcore/'));
    if (!links.length) return;
    const paths = links.map(([name, spec]) => packageCheckout(root, name, spec));
    const packages = paths[0];
    if (!packages || paths.some((path) => path !== packages)) return;
    // Permission wildcards and cmd expansion characters must never come from a folder name.
    if (network(packages) || unsafe(packages) || root === packages) return;
    if (inside(packages, root) || inside(root, packages)) return;
    return packages;
  } catch {
    return;
  }
}
