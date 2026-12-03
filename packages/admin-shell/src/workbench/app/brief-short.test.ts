import type { PlanFacts } from '@buffcore/contracts/workbench';
import { describe, expect, it } from 'vitest';
import { briefShort, firstSentence, whoRow } from './brief-short.ts';

type Facts = NonNullable<PlanFacts['brief']>;
const part = (heading: string, text: string, summary: string[] = []) => ({
  heading,
  summary,
  text,
});

const long: Facts = {
  kind: 'b2b',
  sections: {
    'The idea': 'Lantern fills shifts for small groups. It reminds people twice.',
    'Who it is for':
      '- Coordinators, first.\n- Volunteers.\n\nLantern replaces:\n\n- A spreadsheet.',
    'B2B or B2C': 'B2B: the group is the customer. Volunteers never pay.',
    'How it earns': 'Free up to 40 volunteers. Then $12 a month.',
    'Must do':
      '### Filling the week\n- Create a group\n- Post shifts\n- A link\n- Sign in\n- Take a shift\n- Roles',
    Later: '- Several sites\n- Paid staff',
    'The jobs': '1. Post the week',
  },
  parts: [
    part('The idea', 'Lantern fills shifts…', ['Every shift filled, nobody chased.']),
    part('Who it is for', '- **Coordinators,** first.', [
      'Coordinators (console): one or two per group.',
      'Volunteers (app): phone first.',
      'The treasurer',
    ]),
    part('Must do', '### Filling the week\n\n1. Create a group', [
      'Post next week from last week',
      'Take a shift in two taps',
    ]),
    part('Later', '- Several sites\n- Paid staff'),
    part('The jobs', '1. Post the week'),
  ],
};

describe('the brief, short first', () => {
  it('takes the agent’s summary lines first', () => {
    const brief = briefShort(long);
    expect(brief.what).toBe('Every shift filled, nobody chased.');
    expect(brief.who).toEqual([
      { role: 'Coordinators', where: 'console', note: 'One or two per group.' },
      { role: 'Volunteers', where: 'app', note: 'Phone first.' },
      { role: 'The treasurer' },
    ]);
    // Must have shows its summaries and counts every item the section holds.
    expect(brief.must).toEqual(['Post next week from last week', 'Take a shift in two taps']);
    expect(brief.mustCount).toBe(6);
  });

  it('shows a section’s first sentence when it has no summary', () => {
    const brief = briefShort(long);
    expect(brief.earns).toBe('Free up to 40 volunteers.');
    // Kind: its own line, without the B2B the chip already says.
    expect(brief).toMatchObject({ kind: 'B2B', kindLine: 'The group is the customer.' });
    expect(brief.later).toEqual(['Several sites', 'Paid staff']);
    expect(brief.laterCount).toBeUndefined();
    // Without summaries, Who lists the people (its first list), not what they use today.
    const plain = briefShort({ ...long, parts: [] });
    expect(plain.who).toEqual([{ role: 'Coordinators, first.' }, { role: 'Volunteers.' }]);
    expect(plain.what).toBe('Lantern fills shifts for small groups.');
  });

  it('leaves out what the brief does not have, never a placeholder', () => {
    const brief = briefShort({ sections: { 'The idea': 'Notes keeps notes' }, parts: [] });
    expect(brief).toEqual({
      what: 'Notes keeps notes',
      who: [],
      kind: undefined,
      earns: '',
      must: [],
      later: [],
      questions: [],
    });
    expect(briefShort(null).what).toBe('');
  });

  it('keeps each shown section’s whole text for Read more, and every section for the whole brief', () => {
    const brief = briefShort(long);
    expect(Object.keys(brief.read ?? {})).toEqual(['what', 'who', 'must', 'later']);
    expect(brief.read?.must).toEqual({
      heading: 'Must do',
      text: '### Filling the week\n\n1. Create a group',
    });
    expect(brief.whole?.map((p) => p.heading)).toEqual([
      'The idea',
      'Who it is for',
      'Must do',
      'Later',
      'The jobs',
    ]);
  });

  it('reads a sentence and a Who line in their plain forms', () => {
    expect(firstSentence('"Every shift filled." Then more.')).toBe('"Every shift filled."');
    expect(firstSentence('- No full stop here\n- Second')).toBe('No full stop here');
    expect(firstSentence('')).toBe('');
    expect(whoRow('Front desk (the console)')).toEqual({ role: 'Front desk', where: 'console' });
    expect(whoRow('Patients: phone first')).toEqual({ role: 'Patients', note: 'Phone first' });
    expect(whoRow('Volunteers (18+): phone first')).toEqual({
      role: 'Volunteers (18+)',
      note: 'Phone first',
    });
    expect(whoRow('Volunteers (18+)')).toEqual({ role: 'Volunteers (18+)' });
    // A quote is shown as its words, never with its marker.
    expect(firstSentence('> The line: every shift filled. More.')).toBe(
      'The line: every shift filled.',
    );
  });
});
