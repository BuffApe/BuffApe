// The Expo pins of the product template must agree with the peers of the packages they sit
// beside. A bump of any Expo pin in the template must refresh test/expo-peers.json from the lab
// registry first (host only: builders have no registry).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import peerFixture from './test/expo-peers.json' with { type: 'json' };

interface Manifest {
  name: string;
  private?: boolean;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
}

const root = resolve(import.meta.dirname, '../../..');
const packages = join(root, 'packages');
const readManifest = (file: string): Manifest => JSON.parse(readFileSync(file, 'utf8'));
const published = readdirSync(packages)
  .map((dir) => ({ dir: join(packages, dir), file: join(packages, dir, 'package.json') }))
  .filter(({ file }) => existsSync(file))
  .map(({ dir, file }) => ({ dir, manifest: readManifest(file) }))
  .filter(({ manifest }) => !manifest.private);

function missingPeers(owner: Manifest, dependency: Manifest): string[] {
  return Object.entries(dependency.peerDependencies ?? {})
    .filter(([name]) => !dependency.peerDependenciesMeta?.[name]?.optional)
    .filter(([name]) => !owner.dependencies?.[name] && !owner.peerDependencies?.[name])
    .map(([name, range]) => `${dependency.name} requires ${name}@${range}`);
}

describe("published packages supply their dependencies' required peers offline (BR57)", () => {
  it.each(published)('$manifest.name declares every required peer', ({ dir, manifest }) => {
    const missing = Object.keys(manifest.dependencies ?? {}).flatMap((name) => {
      const dependency = readManifest(join(dir, 'node_modules', name, 'package.json'));
      return missingPeers(manifest, dependency);
    });
    expect(missing).toEqual([]);
  });

  it("supplies the optional agent SDK's required peers", () => {
    const dir = join(packages, 'modules');
    const owner = readManifest(join(dir, 'package.json'));
    const name = '@anthropic-ai/claude-agent-sdk';
    const dependency = readManifest(join(dir, 'node_modules', name, 'package.json'));
    expect(owner.peerDependenciesMeta?.[name]?.optional).toBe(true);
    expect(owner.dependencies?.[name]).toBeUndefined();
    expect(missingPeers(owner, dependency)).toEqual([]);
  });

  it('ignores optional peers and accepts dependencies or peers, including optional peers', () => {
    const dependency: Manifest = {
      name: 'library',
      peerDependencies: { missing: '1', direct: '1', peer: '1', optional: '1' },
      peerDependenciesMeta: { optional: { optional: true } },
    };
    expect(
      missingPeers(
        {
          name: 'owner',
          dependencies: { direct: '1' },
          peerDependencies: { peer: '1' },
          peerDependenciesMeta: { peer: { optional: true } },
        },
        dependency,
      ),
    ).toEqual(['library requires missing@1']);
  });

  it('makes the stranger product installation strict about required peers', () => {
    const script = readFileSync(join(root, 'scripts/stranger.mjs'), 'utf8');
    expect(script).toContain(
      "run('pnpm install --no-frozen-lockfile --strict-peer-dependencies=true', product, env)",
    );
  });
});

type Triple = [number, number, number];
const triple = (version: string): Triple => {
  const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);
  return [major, minor, patch];
};
const atLeast = (a: Triple, b: Triple): boolean =>
  a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] >= b[2];

/** `*`, `^x.y.z`, `~x.y.z` and `>=x.y.z`: the forms the Expo peers use; anything else throws. */
function accepts(range: string, version: string): boolean {
  if (range === '*') return true;
  const found = /^([\^~]|>=) ?(\d+\.\d+\.\d+)$/.exec(range);
  if (!found) throw new Error(`unsupported range ${range}`);
  const [, op, base] = found as unknown as [string, string, string];
  const [v, b] = [triple(version), triple(base)];
  if (!atLeast(v, b)) return false;
  if (op === '>=') return true;
  if (op === '~') return v[0] === b[0] && v[1] === b[1];
  return b[0] > 0 ? v[0] === b[0] : v[1] === b[1];
}

describe('the product template pins agree with their Expo peers', () => {
  const template = readManifest(join(root, 'packages/cli/templates/product/apps/app/package.json'));
  const pins: Record<string, string> = {
    ...(template as { devDependencies?: Record<string, string> }).devDependencies,
    ...template.dependencies,
  };
  const { _comment, ...fixture } = peerFixture as unknown as Record<string, Record<string, string>>;

  it('reads ranges as semver does', () => {
    expect(_comment).toMatch(/lab registry/);
    expect(accepts('^57.0.25', '57.0.25')).toBe(true);
    expect(accepts('^57.0.25', '57.0.23')).toBe(false);
    expect(accepts('^57.0.4', '58.0.0')).toBe(false);
    expect(accepts('~57.0.24', '57.0.25')).toBe(true);
    expect(accepts('~57.0.24', '57.1.0')).toBe(false);
    expect(accepts('>=13.2.0', '14.0.0')).toBe(true);
    expect(accepts('*', '1.0.0')).toBe(true);
    expect(() => accepts('~19.0.1 || ~19.1.2', '19.0.1')).toThrow('unsupported');
  });

  it.each(Object.entries(fixture))('%s accepts the template pins', (owner, peers) => {
    const wrong = Object.entries(peers)
      .filter(([name]) => pins[name] !== undefined)
      .filter(([name, range]) => !accepts(range, pins[name] as string))
      .map(([name, range]) => `${owner} wants ${name}@${range}, the template pins ${pins[name]}`);
    expect(wrong).toEqual([]);
  });

  it('checks the pins that matter', () => {
    const checked = Object.values(fixture).flatMap((peers) => Object.keys(peers));
    for (const name of ['expo-constants', '@expo/metro-runtime', 'expo-font', '@expo/log-box']) {
      expect(checked).toContain(name);
      expect(pins[name]).toBeDefined();
    }
  });
});
