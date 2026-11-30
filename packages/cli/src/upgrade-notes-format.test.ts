import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { notesCrossed, parseChangelog } from './commands/upgrade-notes.ts';

/** Mask Markdown code spans without turning their text into leading whitespace. */
function withoutCode(text: string): string {
  return text.replace(/(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g, (span) =>
    span.replace(/[^\r\n]/g, 'x'),
  );
}

/** Every scoped mention outside code must become a group, whatever precedes it. */
function unreadNotes(changelog: string): string[] {
  const visible = withoutCode(changelog);
  const releases = parseChangelog(visible);
  return visible.split(/^(?=## )/m).flatMap((section) => {
    const version = section.match(/^## v(\d+\.\d+\.\d+)/)?.[1];
    if (!version) return [];
    const notes = [...section.matchAll(/\*\*Upgrade notes\*\*[ \t]+\(/g)].length;
    const groups = releases
      .find((release) => release.version === version)
      ?.groups.filter((group) => /^\*\*Upgrade notes\*\*[ \t]+\(/.test(group.text));
    const read = groups?.length ?? 0;
    return notes === read ? [] : [`v${version}: ${notes} scoped notes, ${read} groups`];
  });
}

/** A bullet that asks existing products for a step ("Upgrade note, existing products ...", "existing products should add ..."). */
const STEP = /upgrade note,? existing|existing products? (?:should|can add|copy|copies)/i;

/** Releases from before this check whose bullets name a step without a notes group that holds it. */
const STEPS_BEFORE_THE_CHECK: Record<string, string> = {
  '0.8.0': 'its steps sit inside bullets, ahead of the notes groups',
  '0.7.0': 'the template-copy step sits in a bullet, ahead of the notes groups',
};

/**
 * Each bullet that asks existing products for a step must have its `code` terms in a notes group
 * of its release, so `ape upgrade` prints the step. Returns `vX: term` for each one that has not.
 */
function unprintedSteps(changelog: string): string[] {
  const releases = parseChangelog(changelog);
  return changelog
    .replace(/\r\n/g, '\n')
    .split(/^(?=## )/m)
    .flatMap((section) => {
      const version = section.match(/^## v(\d+\.\d+\.\d+)/)?.[1];
      if (!version || version in STEPS_BEFORE_THE_CHECK) return [];
      const groups = releases.find((release) => release.version === version)?.groups ?? [];
      return section.split(/\n\s*\n/).flatMap((paragraph) => {
        const at = paragraph.search(STEP);
        if (at < 0) return [];
        const terms = [...paragraph.slice(at).matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
        const printed = groups.map((group) => group.text).join('\n');
        return terms
          .filter((term) => !printed.includes(term))
          .map((term) => `v${version}: ${term}`);
      });
    });
}

describe('upgrade note positions', () => {
  const scopes = [
    { scope: '`ai`', features: ['ai'] },
    { scope: '`ai` or `realtime`', features: ['ai', 'realtime'] },
    { scope: 'every product with agents', features: [] },
  ];

  for (const prefix of ['', '  ', '- ', '  - ']) {
    it.each(scopes)(`reads a note after ${JSON.stringify(prefix)} with scope $scope`, (given) => {
      const note = `**Upgrade notes** (${given.scope}): Pin the release.`;
      const text = [
        '## v1.0.0',
        '- The change.',
        `${prefix}${note}`,
        '### Next',
        '- Unrelated.',
      ].join('\n');
      expect(parseChangelog(text)[0]?.groups).toEqual([{ text: note, features: given.features }]);
      expect(unreadNotes(text)).toEqual([]);
    });
  }

  it.each(['  ', '- ', '  - '])(
    'ends a %j note before the next surrounding list item',
    (prefix) => {
      const note = '**Upgrade notes** (`ai`): Pin the release.';
      const indent = ' '.repeat(prefix.length);
      const text = [
        '## v1.0.0',
        '- The change.',
        `${prefix}${note}`,
        '',
        `${indent}Keep this continuation.`,
        '',
        '- Unrelated change.',
        '  Its paragraph is unrelated too.',
      ].join('\n');
      expect(parseChangelog(text)[0]?.groups).toEqual([
        { text: `${note}\n\n${indent}Keep this continuation.`, features: ['ai'] },
      ]);
      expect(notesCrossed(text, '0.9.0', '1.0.0', ['ai'])).not.toContain('Unrelated');
      expect(notesCrossed(text, '0.9.0', '1.0.0', [])).not.toContain('Pin the release');
    },
  );

  it('keeps consecutive notes separate across indentation and CRLF endings', () => {
    const text = [
      '## v1.0.0',
      '  **Upgrade notes** (`ai`): First.',
      '- **Upgrade notes** (`realtime`): Second.',
      '**Upgrade notes** (every product): Third.',
    ].join('\r\n');
    expect(parseChangelog(text)[0]?.groups).toEqual([
      { text: '**Upgrade notes** (`ai`): First.', features: ['ai'] },
      { text: '**Upgrade notes** (`realtime`): Second.', features: ['realtime'] },
      { text: '**Upgrade notes** (every product): Third.', features: [] },
    ]);
    expect(unreadNotes(text)).toEqual([]);
  });
});

describe('per-item upgrade notes', () => {
  it('keeps each scope in an indented per-item group', () => {
    const text = [
      '## v1.0.0',
      '  **Upgrade notes:**',
      '',
      '  - **`consent`:** Consent changes.',
      '  - **`realtime`:** Realtime changes.',
    ].join('\n');
    expect(parseChangelog(text)[0]?.groups).toEqual([
      { text: '- **`consent`:** Consent changes.', features: ['consent'] },
      { text: '- **`realtime`:** Realtime changes.', features: ['realtime'] },
    ]);
    const notes = notesCrossed(text, '0.9.0', '1.0.0', ['realtime']);
    expect(notes).toContain('Realtime changes.');
    expect(notes).not.toContain('Consent changes.');
  });

  it('reads the three groups and their features in the real v0.7.2 section', () => {
    const changelog = readFileSync(new URL('../../../CHANGELOG.md', import.meta.url), 'utf8');
    const release = parseChangelog(changelog).find((item) => item.version === '0.7.2');
    expect(release?.groups.map((group) => group.features)).toEqual([
      ['consent'],
      ['realtime'],
      ['consent'],
    ]);
    expect(release?.groups.map((group) => group.text)).toEqual([
      expect.stringContaining('consent.errors.profileRequired'),
      expect.stringContaining('consent_withdrawn'),
      expect.stringContaining('may no longer be named `seed`'),
    ]);
  });

  it.each(['', '  ', '- '])('keeps the items after a %j per-item heading', (prefix) => {
    const items = ['- **`consent`:** First.', '- **`realtime`:** Second.', '- Everyone.'];
    const text = ['## v1.0.0', `${prefix}**Upgrade notes:**`, '', ...items].join('\n');
    expect(parseChangelog(text)[0]?.groups).toEqual([
      { text: items[0], features: ['consent'] },
      { text: items[1], features: ['realtime'] },
      { text: items[2], features: [] },
    ]);
  });
});

describe('the changelog format guard', () => {
  it.each(['A sentence: ', '- A change. ', '`An inline example` ', '1) '])(
    'rejects every unread scoped mention after %j',
    (prefix) => {
      const text = `## v1.0.0\n${prefix}**Upgrade notes** (every product): Pin the release.`;
      expect(unreadNotes(text)).toEqual(['v1.0.0: 1 scoped notes, 0 groups']);
    },
  );

  it('counts a second scoped mention within an already read group', () => {
    const text = [
      '## v1.0.0',
      '**Upgrade notes** (every product): First. Also **Upgrade notes** (`ai`): Unread.',
    ].join('\n');
    expect(unreadNotes(text)).toEqual(['v1.0.0: 2 scoped notes, 1 groups']);
  });

  it.each(['1. ', '12. ', '  2. '])('reads a numbered note after %j', (prefix) => {
    const note = '**Upgrade notes** (`realtime`): Pin the release.';
    const text = `## v1.0.0\n${prefix}${note}\n- Unrelated change.`;
    expect(parseChangelog(text)[0]?.groups).toEqual([{ text: note, features: ['realtime'] }]);
    expect(unreadNotes(text)).toEqual([]);
  });

  it('reads every scoped note in every release of the repository changelog', () => {
    const changelog = readFileSync(new URL('../../../CHANGELOG.md', import.meta.url), 'utf8');
    expect(unreadNotes(changelog)).toEqual([]);
  });

  it('rejects a release with an unread note even when another note is read', () => {
    const text = [
      '## v1.0.1',
      '**Upgrade notes** (every product): A readable note.',
      '* **Upgrade notes** (`ai`): An unread note.',
      '## v1.0.0',
      '**Upgrade notes** (`realtime`): Another readable note.',
    ].join('\n');
    expect(unreadNotes(text)).toEqual(['v1.0.1: 2 scoped notes, 1 groups']);
  });

  it('allows unscoped prose references and releases with no notes', () => {
    const text = [
      '## v1.0.1',
      '- The reader accepts **Upgrade notes** with feature scopes.',
      '## v1.0.0',
      '- A change with no upgrade steps.',
    ].join('\n');
    expect(unreadNotes(text)).toEqual([]);
  });

  it('ignores examples in single, double and multiline backtick code spans', () => {
    const text = [
      '## v1.0.0',
      '`**Upgrade notes** (every product):`',
      '  ``**Upgrade notes** (`ai`):``',
      '- `**Upgrade notes** (every product):`',
      '``An example spanning lines:',
      '**Upgrade notes** (`ai`): Not a note.',
      '``',
      '**Upgrade notes** (`realtime`): A real note.',
    ].join('\n');
    expect(unreadNotes(text)).toEqual([]);
  });
});

describe('steps for existing products', () => {
  const step = 'Upgrade note, existing products: change `turbo.json`.';

  it('rejects a bullet whose step no notes group prints, even when the release has other notes', () => {
    const text = [
      '## v1.0.0',
      `- A change. ${step}`,
      '',
      '**Upgrade notes** (every product): Unrelated.',
    ].join('\n');
    expect(unprintedSteps(text)).toEqual(['v1.0.0: turbo.json']);
  });

  it('accepts a bullet whose step a notes group repeats, and one with no step', () => {
    const text = [
      '## v1.0.0',
      `- A change. ${step}`,
      '',
      '  **Upgrade notes** (every product): optional. Edit `turbo.json`.',
      '',
      '- Another change that asks nothing.',
    ].join('\n');
    expect(unprintedSteps(text)).toEqual([]);
  });

  it('prints the turbo.json step from v0.8.15 to v0.8.16 and covers the whole changelog', () => {
    const changelog = readFileSync(new URL('../../../CHANGELOG.md', import.meta.url), 'utf8');
    const notes = notesCrossed(changelog, '0.8.15', '0.8.16', null);
    expect(notes).toContain('`turbo.json`');
    expect(notes).toContain('$TURBO_ROOT$/design/**');
    expect(notes).toContain('nothing breaks if you skip it');
    expect(unprintedSteps(changelog)).toEqual([]);
  });
});
