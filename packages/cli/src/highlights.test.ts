import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  cutHighlights,
  highlightsProblems,
  parseHighlights,
  withHighlights,
} from './commands/highlights.ts';

const FIXTURE = [
  '# Changelog',
  '',
  '## Unreleased',
  '',
  '## v0.9.2 (2027-01-20)',
  '',
  '**Highlights**',
  '',
  '- New: Pages load faster.',
  '- Security: Sessions end on sign-out everywhere.',
  '',
  '- **A change.**',
  '',
  '  **Upgrade notes** (`ai`): Pin the purpose.',
  '',
  '## v0.9.1 (2027-01-10)',
  '',
  '**Highlights**',
  '',
  '- Fixed: The chat keeps its place.',
  '',
  '- **Another change.**',
  '',
  '  **Upgrade notes** (every product): Run the migration.',
  '',
  '## v0.8.54 (2026-12-12)',
  '',
  '- **Before the block.**',
  '',
].join('\n');

describe('the Highlights block', () => {
  it('reads each release block with its kinds, date and the features its notes are for', () => {
    expect(parseHighlights(FIXTURE)).toEqual([
      {
        version: '0.9.2',
        date: '2027-01-20',
        lines: [
          { kind: 'new', text: 'Pages load faster.' },
          { kind: 'security', text: 'Sessions end on sign-out everywhere.' },
        ],
        notesFor: ['ai'],
      },
      {
        version: '0.9.1',
        date: '2027-01-10',
        lines: [{ kind: 'fixed', text: 'The chat keeps its place.' }],
        notesFor: ['every'],
      },
    ]);
  });

  it('refuses a release after 0.8.54 without a block, more than five lines, and a filled Unreleased without one', () => {
    expect(highlightsProblems(FIXTURE)).toEqual([]);
    const missing = FIXTURE.replace('**Highlights**\n\n- Fixed: The chat keeps its place.\n', '');
    expect(highlightsProblems(missing)).toEqual(['v0.9.1: no Highlights block at the top']);
    const six = FIXTURE.replace('- New: Pages load faster.', '- New: a\n'.repeat(5).trim());
    expect(highlightsProblems(six)).toEqual(['v0.9.2: 6 highlights, at most 5']);
    const unreleased = FIXTURE.replace('## Unreleased\n', '## Unreleased\n\n- **Work.**\n');
    expect(highlightsProblems(unreleased)).toEqual(['Unreleased: no Highlights block at the top']);
  });

  it("holds for BuffCore's own changelog: from 0.8.55, and Unreleased once it has entries", () => {
    expect(highlightsProblems(readFileSync('../../CHANGELOG.md', 'utf8'))).toEqual([]);
  });

  it('the cut keeps the last ten, writes a stable package.json and leaves every other field', () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      [`## v1.0.${12 - i} (2027-02-01)`, '', '**Highlights**', '', '- Better: Faster.', ''].join(
        '\n',
      ),
    ).join('\n');
    expect(cutHighlights(many).map((r) => r.version)).toEqual(
      Array.from({ length: 10 }, (_, i) => `1.0.${12 - i}`),
    );
    const manifest = '{\n  "name": "@buffcore/cli",\n  "version": "0.9.2"\n}\n';
    const once = withHighlights(manifest, FIXTURE);
    expect(withHighlights(once, FIXTURE)).toBe(once);
    expect(JSON.parse(once)).toMatchObject({ name: '@buffcore/cli', version: '0.9.2' });
    expect(JSON.parse(once).highlights).toEqual(cutHighlights(FIXTURE));
  });

  it("@buffcore/cli's package.json carries what the cut writes from the changelog", () => {
    const changelog = readFileSync('../../CHANGELOG.md', 'utf8');
    const manifest = readFileSync('package.json', 'utf8');
    expect(withHighlights(manifest, changelog), 'run pnpm --filter @buffcore/cli highlights').toBe(
      manifest,
    );
  });

  it("a prerelease (the stranger test's stamp) keeps highlights in its manifest", async () => {
    // The stranger test's helper is plain JavaScript, outside this package.
    const helpers = new URL('../../../scripts/stranger-helpers.mjs', import.meta.url).href;
    const { stamped } = (await import(helpers)) as {
      stamped: (text: string, version: string) => string;
    };
    const text = withHighlights(readFileSync('package.json', 'utf8'), FIXTURE);
    const prerelease = JSON.parse(stamped(text, '0.9.2-stranger.1'));
    expect(prerelease.version).toBe('0.9.2-stranger.1');
    expect(prerelease.highlights).toEqual(cutHighlights(FIXTURE));
  });
});
