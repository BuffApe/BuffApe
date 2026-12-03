import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseBrief } from './commands/ui/plan-brief.ts';

const template = readFileSync(
  join(import.meta.dirname, '../templates/product/plan/brief.md'),
  'utf8',
);

const brief = `# Brief: Lantern

## The idea

> Summary: Lantern fills volunteer shifts for **small** groups.

Lantern fills volunteer shifts for small community groups, and keeps everyone on time.

**The line:** "Every shift filled."

## Who it is for

> Summary: Coordinators (console): one or two per group.
> Summary: Volunteers (app): phone first, from a link.

- **Coordinators,** usually volunteers themselves.
- **Volunteers,** who want to take a shift in a minute.

## Must do

### Filling the week

1. Create a group.
2. Post shifts,
   copied from last week.

## The shape

<Web, phone, console, or all three.>
`;

describe('the brief reader', () => {
  it('reads each section’s summary lines apart from its words', () => {
    const facts = parseBrief(brief);
    expect(facts?.sections['The idea']).toBe(
      'Lantern fills volunteer shifts for small community groups, and keeps everyone on time.\n\nThe line: "Every shift filled."',
    );
    expect(facts?.parts?.map((part) => [part.heading, part.summary])).toEqual([
      ['The idea', ['Lantern fills volunteer shifts for small groups.']],
      [
        'Who it is for',
        [
          'Coordinators (console): one or two per group.',
          'Volunteers (app): phone first, from a link.',
        ],
      ],
      ['Must do', []],
    ]);
  });

  it('keeps each section’s Markdown whole for reading, without the summary or prompts', () => {
    const parts = parseBrief(brief)?.parts ?? [];
    expect(parts.find((part) => part.heading === 'Must do')?.text).toBe(
      '### Filling the week\n\n1. Create a group.\n2. Post shifts,\n   copied from last week.',
    );
    expect(parts.find((part) => part.heading === 'Who it is for')?.text).toBe(
      '- **Coordinators,** usually volunteers themselves.\n- **Volunteers,** who want to take a shift in a minute.',
    );
    // A section with only the template's prompt has nothing to read: no part, never a placeholder.
    expect(parts.some((part) => part.heading === 'The shape')).toBe(false);
  });

  it('gives the untouched template no summaries and no parts', () => {
    const facts = parseBrief(template.replace('{{name}}', 'Notes'));
    expect(facts?.parts).toEqual([]);
    expect(Object.values(facts?.sections ?? {}).every((answer) => answer === '')).toBe(true);
  });

  it('never takes words between a < and a later > for a tag, across lines', () => {
    const facts = parseBrief(
      '## Must do\n\n- Sign a parent (age < 18).\n- Post shifts.\n\n> Note: a quote.\n- <Ask the owner>\n',
    );
    expect(facts?.sections['Must do']).toBe(
      '- Sign a parent (age < 18).\n- Post shifts.\n\n> Note: a quote.',
    );
    expect(facts?.parts?.[0]?.text).toBe(
      '- Sign a parent (age < 18).\n- Post shifts.\n\n> Note: a quote.',
    );
  });

  it('keeps a person’s autolinks and a wrapped line that is not a prompt', () => {
    const body = [
      '<https://lantern.example/signup>',
      '- <help@lantern.example>',
      '',
      '<Ask the owner which plan,',
      'with a trial>',
      '',
      '<b>Bold words</b> stay as text.',
    ].join('\n');
    const facts = parseBrief(`## The shape\n\n${body}\n`);
    expect(facts?.parts?.[0]?.text).toBe(
      '<https://lantern.example/signup>\n- <help@lantern.example>\n\n<b>Bold words</b> stay as text.',
    );
    expect(facts?.sections['The shape']).toContain('<https://lantern.example/signup>');
  });

  it('counts a section written only as its summary as answered, and reads the kind from it', () => {
    const facts = parseBrief(
      '## The idea\n\n> Summary: Lantern fills shifts.\n\n## B2B or B2C\n\n> Summary: B2B, the group pays.\n',
    );
    expect(facts?.sections).toEqual({
      'The idea': 'Lantern fills shifts.',
      'B2B or B2C': 'B2B, the group pays.',
    });
    expect(facts?.kind).toBe('b2b');
  });

  it('reads `Resumen:` and a bold Summary as summaries', () => {
    const facts = parseBrief('## Later\n\n> **Summary:** Sites.\n> Resumen: Personal.\n- Sites\n');
    expect(facts?.parts?.[0]?.summary).toEqual(['Sites.', 'Personal.']);
  });

  it('takes a summary only from its marker, in any case, and drops an empty one', () => {
    const facts = parseBrief('## How it earns\n\n> summary:   \n> SUMMARY: Free.\n> A quote.\n');
    expect(facts?.parts).toEqual([
      { heading: 'How it earns', summary: ['Free.'], text: '> A quote.' },
    ]);
  });
});
