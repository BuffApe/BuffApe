import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  bumpPin,
  bumpRanges,
  compareVersions,
  featuresOf,
  packageFiles,
  parseVersion,
  pinOf,
} from './commands/upgrade-files.ts';
import {
  changelogOf,
  installedChangelog,
  notesCrossed,
  parseChangelog,
} from './commands/upgrade-notes.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A folder holding these files (and any folders they sit in). */
function folder(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'ape-upgrade-notes-'));
  dirs.push(root);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}

const CHANGELOG = `# Changelog

## v0.7.0 (in progress)

### Groundwork

- Not a note, and not under Upgrade notes.

### Upgrade notes

**\`webhooks\`**

1. Webhooks sign their bodies.

## v0.6.0 (2026-10-20)

### Upgrade notes

From v0.5, by feature. The \`devices\` and \`ai\` parts below are only for products that use them.

**Routes**

1. An action route needs a name.

**\`api-keys\` or \`mcp-server\`**

1. Keys expire.

**\`realtime\` and \`voice\` (to turn them on)**

1. Pin the release.

**\`consent\`**

1. Consent needs a kind.

## v0.5.1 (2026-10-18)

A patch: it breaks nothing.

## v0.5.0 (2026-10-14)

### Upgrade notes

None: first release.
`;

describe('the changelog', () => {
  it('splits into releases, each with its upgrade notes in groups by their bold headings', () => {
    const releases = parseChangelog(CHANGELOG);
    expect(releases.map((r) => [r.version, r.heading, r.groups.length])).toEqual([
      ['0.7.0', 'v0.7.0 (in progress)', 1],
      ['0.6.0', 'v0.6.0 (2026-10-20)', 5],
      ['0.5.1', 'v0.5.1 (2026-10-18)', 0],
      ['0.5.0', 'v0.5.0 (2026-10-14)', 1],
    ]);
    // Only a heading's backticked words count, and only those that are features.
    expect(releases[1]?.groups.map((g) => g.features)).toEqual([
      [],
      [],
      ['api-keys', 'mcp-server'],
      ['realtime'],
      ['consent'],
    ]);
  });

  it('reads a changelog with Windows line endings', () => {
    const releases = parseChangelog(CHANGELOG.replaceAll('\n', '\r\n'));
    expect(releases[1]?.groups).toHaveLength(5);
    expect(releases[1]?.groups[1]?.text).not.toContain('\r');
  });
});

describe('the notes crossed', () => {
  const on = ['ai', 'realtime'];

  it('are the releases above the old one, up to the new one, oldest first', () => {
    const text = notesCrossed(CHANGELOG, '0.5.0', '0.6.0', on);
    expect(text.indexOf('## v0.6.0')).toBe(0);
    expect(text).not.toContain('v0.5.0 (');
    expect(text).not.toContain('Webhooks sign');
    expect(text).not.toContain('first release');

    const both = notesCrossed(CHANGELOG, '0.4.0', '0.7.0', ['webhooks']);
    expect(both).toContain('None: first release.');
    expect(both.indexOf('## v0.5.0')).toBeLessThan(both.indexOf('## v0.6.0'));
    expect(both.indexOf('## v0.6.0')).toBeLessThan(both.indexOf('## v0.7.0'));
  });

  it('show the core for everyone, and a feature only to a product that has it on', () => {
    const text = notesCrossed(CHANGELOG, '0.5.0', '0.6.0', on);
    expect(text).toContain('An action route needs a name');
    expect(text).toContain('Pin the release');
    expect(text).not.toContain('Consent needs a kind');
    expect(text).not.toContain('Keys expire');
  });

  it('show a group naming two features when either is on', () => {
    expect(notesCrossed(CHANGELOG, '0.5.0', '0.6.0', ['mcp-server'])).toContain('Keys expire');
  });

  it('show the words before the first heading to everyone, whatever features they mention', () => {
    expect(notesCrossed(CHANGELOG, '0.5.0', '0.6.0', [])).toContain('From v0.5, by feature.');
  });

  it('name what was left out because its feature is off, once each', () => {
    const text = notesCrossed(CHANGELOG, '0.5.0', '0.6.0', ['ai']);
    expect(text).toContain(
      'Left out, because their features are off: `api-keys`, `mcp-server` (v0.6.0), `realtime` (v0.6.0), `consent` (v0.6.0).',
    );
  });

  it('show every group when the config does not list its features', () => {
    const text = notesCrossed(CHANGELOG, '0.5.0', '0.6.0', null);
    for (const note of ['Keys expire', 'Pin the release', 'Consent needs a kind'])
      expect(text).toContain(note);
    expect(text).not.toContain('Left out');
  });

  it('say so when nothing is due', () => {
    expect(notesCrossed(CHANGELOG, '0.6.0', '0.6.0', on)).toBe(
      'No upgrade notes for the features that are on, from v0.6.0 to v0.6.0.',
    );
  });

  it("read BuffCore's own changelog: a tagged release's notes split by feature", () => {
    const real = readFileSync(new URL('../../../CHANGELOG.md', import.meta.url), 'utf8');
    const withAi = notesCrossed(real, '0.3.1', '0.4.0', ['ai']);
    expect(withAi).toContain('## v0.4.0');
    expect(withAi).toContain('**`ai`**');
    expect(withAi).toContain('**`content`**'); // a core module: every product
    const withoutAi = notesCrossed(real, '0.3.1', '0.4.0', []);
    expect(withoutAi).not.toContain('**`ai`**');
    expect(withoutAi).toContain('**`content`**');
    expect(withoutAi).toContain('Left out, because their features are off: `ai` (v0.4.0)');
  });

  it('read a bold **Upgrade notes** (…): group in any subsection, as v0.7 writes them', () => {
    const text = [
      '## v0.7.0 (2026-10-23)',
      '',
      '### Composition',
      '',
      '- Not a note.',
      '',
      '**Upgrade notes** (every product):',
      '',
      '- Duplicates stop the start.',
      '',
      '**Upgrade notes** (`analytics`):',
      '',
      '- Activity moves.',
      '',
      '### Agents',
      '',
      '**Upgrade notes** (every product): add an `agents` list.',
      '',
      '### Fixes',
      '',
      '- Not a note either.',
    ].join('\n');
    const [release] = parseChangelog(text);
    expect(release?.groups.map((g) => g.features)).toEqual([[], ['analytics'], []]);
    const shown = notesCrossed(text, '0.6.1', '0.7.0', []);
    expect(shown).toContain('Duplicates stop the start.');
    expect(shown).toContain('add an `agents` list.');
    expect(shown).not.toContain('Not a note');
    expect(shown).not.toContain('Activity moves.');
    expect(shown).toContain('Left out, because their features are off: `analytics` (v0.7.0)');
  });

  it("read BuffCore's own changelog from a product on v0.6.1 upgrading to v0.7.x", () => {
    const real = readFileSync(new URL('../../../CHANGELOG.md', import.meta.url), 'utf8');
    const text = notesCrossed(real, '0.6.1', '0.7.1', []);
    expect(text).not.toContain('No upgrade notes');
    expect(text.indexOf('## v0.7.0')).toBe(0);
    expect(text).toContain('## v0.7.1');
    expect(text).toContain('**Duplicates now stop the start.**');
    expect(text).not.toContain('The activity events move to the composition');
    expect(notesCrossed(real, '0.6.1', '0.7.0', ['analytics'])).toContain(
      'The activity events move to the composition',
    );
  });
});

describe('where the changelog is', () => {
  it('is CHANGELOG.md in the installed @buffcore/cli', () => {
    const root = folder({ 'node_modules/@buffcore/cli/CHANGELOG.md': 'the published one' });
    expect(installedChangelog(root)).toBe('the published one');
  });

  it("is the checkout's when the product is linked: nothing ships in packages/cli there", () => {
    const checkout = folder({
      'CHANGELOG.md': 'the checkout one',
      'packages/cli/package.json': '{}',
    });
    const product = folder({});
    mkdirSync(join(product, 'node_modules', '@buffcore'), { recursive: true });
    // A junction needs no privilege on Windows; elsewhere the type is ignored.
    symlinkSync(
      join(checkout, 'packages', 'cli'),
      join(product, 'node_modules', '@buffcore', 'cli'),
      'junction',
    );
    expect(installedChangelog(product)).toBe('the checkout one');
  });

  it('is not some changelog two folders up from any other install', () => {
    const root = folder({ 'CHANGELOG.md': 'not ours', 'a/b/package.json': '{}' });
    expect(changelogOf(join(root, 'a', 'b'))).toBeNull();
    expect(installedChangelog(folder({}))).toBeNull();
  });
});

describe("BuffCore's own CHANGELOG.md", () => {
  const real = readFileSync(new URL('../../../CHANGELOG.md', import.meta.url), 'utf8');

  it('prints the steps to update the generated Compose and Metro files in existing products', () => {
    const cut = /^## v0\.8\.35\b/m.test(real)
      ? real
      : real.replace(/^## Unreleased$/m, '## v0.8.35');
    const notes = notesCrossed(cut, '0.8.34', '0.8.35', []);
    expect(notes).toContain('`infra/docker/compose.yml`');
    expect(notes).toContain('`restart: unless-stopped`');
    expect(notes).toContain('`postgres`, `redis` and `rustfs`');
    expect(notes).toContain('`pnpm services:up`');
    expect(notes).toContain('`apps/app/metro.config.cjs`');
    expect(notes).toContain('`coverage/` and `.ape/`');
    expect(notes).toContain('restart Metro');
  });

  it('crossing 0.7.0 to 0.7.2 prints v0.7.1 for every product and v0.7.2 for its features', () => {
    const notes = notesCrossed(real, '0.7.0', '0.7.2', ['consent', 'realtime']);
    expect(notes).toContain('## v0.7.1');
    expect(notes).toContain('198.18.44.0/24'); // `**Upgrade notes** (every product):`
    expect(notes).toContain('## v0.7.2');
    expect(notes).toContain('consent.errors.profileRequired'); // `**Upgrade notes:**`'s items
    expect(notes).toContain('may no longer be named `seed`');
    expect(notes).toContain('`consent_withdrawn`, which the product');
    expect(notes).not.toContain('Left out');
    expect(notes.indexOf('## v0.7.1')).toBeLessThan(notes.indexOf('## v0.7.2'));
  });

  it('leaves out the items for features that are off, and names them', () => {
    const notes = notesCrossed(real, '0.7.0', '0.7.2', []);
    expect(notes).toContain('198.18.44.0/24');
    expect(notes).not.toContain('## v0.7.2');
    expect(notes).not.toContain('consent.errors.profileRequired');
    expect(notes).not.toContain('`consent_withdrawn`, which the product');
    expect(notes).toContain(
      'Left out, because their features are off: `consent` (v0.7.2), `realtime` (v0.7.2).',
    );
  });

  it('reads the notes of every release that has them', () => {
    const empty = parseChangelog(real).filter((r) => r.groups.length === 0);
    // Releases that broke nothing; any other release's notes are in a form the reader misses.
    expect(empty.map((r) => r.version)).not.toContain('0.7.0');
    expect(empty.map((r) => r.version)).not.toContain('0.7.1');
    expect(empty.map((r) => r.version)).not.toContain('0.7.2');
  });
});

describe('versions', () => {
  it('compare by number, not by text', () => {
    expect(compareVersions('0.10.0', '0.9.0')).toBeGreaterThan(0);
    expect(compareVersions('0.4.0', '0.4.1')).toBeLessThan(0);
    expect(compareVersions('1.0.0', '0.99.99')).toBeGreaterThan(0);
    expect(compareVersions('0.6.0', '0.6.0')).toBe(0);
  });

  it('put a prerelease just before its release', () => {
    expect(compareVersions('0.6.0-stranger.20261023031524', '0.6.0')).toBeLessThan(0);
    expect(compareVersions('0.6.0-stranger.20261023031524', '0.5.9')).toBeGreaterThan(0);
    expect(compareVersions('0.7.2', '0.6.0-stranger.20261023031524')).toBeGreaterThan(0);
    expect(compareVersions('0.6.0-stranger.1', '0.6.0-stranger.2')).toBeLessThan(0);
  });

  it("are x.y.z, with or without the tag's v", () => {
    expect(parseVersion(' v0.6.0 ')).toBe('0.6.0');
    expect(() => parseVersion('0.6.0-rc.1')).toThrow(/not a release/);
  });
});

describe('the pin and the features', () => {
  const config =
    "export default defineProduct({\n  buffcore: '0.4.0',\n  features: ['ai', \"profiles\"],\n});\n";

  it('read a pin to a prerelease, as a product made from a test registry has', () => {
    const made = config.replace("'0.4.0'", "'0.6.0-stranger.20261023031524'");
    expect(pinOf(made)).toBe('0.6.0-stranger.20261023031524');
    expect(bumpPin(made, '0.7.2')).toBe(config.replace('0.4.0', '0.7.2'));
  });

  it('are read from the text, and the pin is replaced where it stands', () => {
    expect(pinOf(config)).toBe('0.4.0');
    expect(featuresOf(config)).toEqual(['ai', 'profiles']);
    expect(bumpPin(config, '0.6.0')).toBe(config.replace('0.4.0', '0.6.0'));
    expect(bumpPin(config.replace("'0.4.0'", '"0.4.0"'), '0.6.0')).toContain('buffcore: "0.6.0"');
  });

  it('say when they cannot be read', () => {
    expect(() => pinOf('export default {}')).toThrow(/No pin/);
    expect(featuresOf('export default { features: ALL }')).toBeNull();
    expect(featuresOf('features: []')).toEqual([]);
  });

  it('leave a link, a workspace spec and every other package alone', () => {
    const text =
      '{"@buffcore/a": "link:../x", "@buffcore/b": "workspace:*", "@buffcore/c": "1.0.0", "react": "1.0.0"}';
    const bumped = bumpRanges(text, '0.6.0');
    expect(bumped.text).toBe(
      '{"@buffcore/a": "link:../x", "@buffcore/b": "workspace:*", "@buffcore/c": "0.6.0", "react": "1.0.0"}',
    );
    expect(bumped.seen).toEqual(['1.0.0']);
  });
});

describe('the workspace', () => {
  const listed = async (root: string) =>
    (await packageFiles(root)).map((f) => relative(root, f).replaceAll('\\', '/')).sort();

  it('is the root and the folders pnpm-workspace.yaml names, with their package.json', async () => {
    const root = folder({
      'package.json': '{}',
      'pnpm-workspace.yaml': [
        '# the workspace',
        'packages:',
        "  - 'apps/*'",
        '  - "packages/**"   # any depth',
        '  - tools/cli',
        '  - "!packages/skipped"',
        '  - ./libs/app-*',
        'catalog:',
        '  - not/a/package',
      ].join('\n'),
      'apps/api/package.json': '{}',
      'apps/empty/readme.md': '',
      'packages/a/package.json': '{}',
      'packages/a/deep/b/package.json': '{}',
      'tools/cli/package.json': '{}',
      'tools/other/package.json': '{}',
      'libs/app-one/package.json': '{}',
      'libs/lib-two/package.json': '{}',
      'not/a/package/package.json': '{}',
      'node_modules/x/package.json': '{}',
      'packages/node_modules/y/package.json': '{}',
      '.ape/wt/s1/package.json': '{}',
    });
    expect(await listed(root)).toEqual([
      'apps/api/package.json',
      'libs/app-one/package.json',
      'package.json',
      'packages/a/deep/b/package.json',
      'packages/a/package.json',
      'tools/cli/package.json',
    ]);
  });

  it('skips dot folders (a worktree in .ape/wt) and node_modules at any depth', async () => {
    const root = folder({
      'package.json': '{}',
      'pnpm-workspace.yaml': 'packages:\n  - "**"\n',
      'a/package.json': '{}',
      'a/node_modules/dep/package.json': '{}',
      'node_modules/x/package.json': '{}',
      '.ape/wt/s1/package.json': '{}',
      'b/.cache/c/package.json': '{}',
    });
    expect(await listed(root)).toEqual(['a/package.json', 'package.json']);
  });

  it('is only the root without a workspace file, or with the list at the same indent as its key', async () => {
    expect(await listed(folder({ 'package.json': '{}', 'apps/a/package.json': '{}' }))).toEqual([
      'package.json',
    ]);
    const root = folder({
      'package.json': '{}',
      'pnpm-workspace.yaml': 'packages:\r\n- apps/*\r\n',
      'apps/a/package.json': '{}',
    });
    expect(await listed(root)).toEqual(['apps/a/package.json', 'package.json']);
  });
});
