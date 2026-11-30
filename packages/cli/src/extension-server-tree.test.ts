import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface Package {
  name: string;
  exports?: Record<string, string>;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
}

const packagesDir = new URL('../../', import.meta.url);
const packages = new Map(
  readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const pkg: Package = JSON.parse(
        readFileSync(new URL(`${entry.name}/package.json`, packagesDir), 'utf8'),
      );
      return [pkg.name, pkg] as const;
    }),
);

// Include optional workspace peers: a product's root may supply an extension's UI packages,
// and their own required peers must not cause pnpm to install React Native for the API.
function nativeRequirements(name: string, seen = new Set<string>()): string[] {
  if (seen.has(name)) return [];
  seen.add(name);
  const pkg = packages.get(name);
  if (!pkg) return [];
  const required = [
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.optionalDependencies ?? {}),
    ...Object.keys(pkg.peerDependencies ?? {}).filter(
      (peer) => !pkg.peerDependenciesMeta?.[peer]?.optional,
    ),
  ];
  const failures = required.includes('react-native') ? [`${name} -> react-native`] : [];
  const workspace = new Set([...required, ...Object.keys(pkg.peerDependencies ?? {})]);
  for (const dependency of workspace) {
    failures.push(...nativeRequirements(dependency, seen).map((chain) => `${name} -> ${chain}`));
  }
  return failures;
}

describe('first-party extension server trees', () => {
  const extensions = [...packages.values()].filter(
    (pkg) => pkg.exports?.['.']?.endsWith('/server.ts') || pkg.exports?.['./app'],
  );

  it('covers every shipped extension, including those with app entries', () => {
    expect(extensions.map((pkg) => pkg.name)).toEqual(
      expect.arrayContaining([
        '@buffcore/affiliates',
        '@buffcore/feedback',
        '@buffcore/payments',
        '@buffcore/waitlist',
      ]),
    );
  });

  it.each(extensions)('$name does not auto-install React Native for its API', ({ name }) => {
    expect(nativeRequirements(name)).toEqual([]);
  });
});
