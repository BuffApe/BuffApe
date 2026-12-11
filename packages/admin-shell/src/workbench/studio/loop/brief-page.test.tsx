import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { BriefPage, type BriefSample } from './BriefPage.tsx';
import type { BriefDoc } from './types.ts';

afterEach(cleanup);

const must = `The first release does **two jobs** well.

### Filling the week

1. Create a group.
2. Post shifts,
   copied from last week.

### The day

3. Who is in.

<script>alert(1)</script> <img src=x onerror="alert(2)"> [a link](javascript:alert(3))`;

const brief: BriefDoc = {
  what: 'Lantern fills volunteer shifts.',
  who: [
    { role: 'Coordinators', where: 'console', note: 'One or two per group.' },
    { role: 'Volunteers', where: 'app', note: 'Phone first.' },
  ],
  kind: 'B2B',
  kindLine: 'The group is the customer.',
  must: ['Create a group', 'Post shifts', 'Who is in', 'Who is late', 'What is empty'],
  mustCount: 12,
  later: ['Several sites'],
  read: {
    what: { heading: 'The idea', text: 'Lantern fills volunteer shifts for small groups.' },
    must: { heading: 'Must do', text: must },
  },
  whole: [
    { heading: 'The idea', text: 'Lantern fills volunteer shifts for small groups.' },
    { heading: 'Must do', text: must },
    { heading: 'The jobs', text: '1. Post the week.' },
    { heading: 'Read-back', text: 'Lantern is for coordinators.' },
  ],
};
const sample = (doc: BriefDoc): BriefSample => ({
  product: { name: 'Lantern', agent: { name: 'Claude Code' } },
  brief: doc,
});
const page = (doc = brief, more: Partial<Parameters<typeof BriefPage>[0]> = {}) =>
  render(
    <LoopLocale>
      <BriefPage sample={sample(doc)} {...more} />
    </LoopLocale>,
  );

describe('the Brief, short first', () => {
  it('shows each section short: Who as a table, Kind, the first few must-haves and N more', () => {
    page();
    expect(screen.getByText('Lantern fills volunteer shifts.')).toBeTruthy();
    const table = screen.getByRole('table');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Role', 'Where', 'What we know']);
    expect(within(table).getByRole('rowheader', { name: 'Coordinators' })).toBeTruthy();
    expect(screen.getByText('The group is the customer.')).toBeTruthy();
    expect(screen.getByText('Who is late')).toBeTruthy();
    expect(screen.queryByText('What is empty')).toBeNull();
    expect(screen.getByText('8 more')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Read more: Must have' }).textContent).toBe(
      'Read all 12',
    );
  });

  it('wraps a long word in Who, in the table and in the phone cards', () => {
    const word = 'x'.repeat(120);
    const doc = { ...brief, who: [{ role: word, where: 'app' as const, note: word }] };
    page(doc);
    expect(screen.getByRole('rowheader', { name: word }).style.overflowWrap).toBe('anywhere');
    expect(screen.getAllByRole('cell').at(-1)?.style.overflowWrap).toBe('anywhere');
    cleanup();
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    try {
      page(doc);
      expect(screen.queryByRole('table')).toBeNull();
      for (const shown of screen.getAllByText(word))
        expect(shown.style.overflowWrap).toBe('anywhere');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('leaves out a section the brief does not have, and Read more without its text', () => {
    page({ ...brief, earns: '', who: [], later: [], read: undefined });
    for (const name of ['How it earns', 'Who uses it', 'Not now'])
      expect(screen.queryByRole('heading', { name })).toBeNull();
    expect(screen.queryByRole('button', { name: /Read more/ })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Must have' })).toBeTruthy();
  });

  it('opens a section whole to read: headings, numbered lists, never HTML or a link', () => {
    const view = page();
    fireEvent.click(screen.getByRole('button', { name: 'Read more: Must have' }));
    const sheet = screen.getByRole('dialog', { name: 'Must have' });
    expect(within(sheet).getByText('plan/brief.md › Must do')).toBeTruthy();
    expect(within(sheet).getByRole('heading', { name: 'Filling the week' })).toBeTruthy();
    const lists = sheet.querySelectorAll('ol');
    expect([...lists].map((ol) => ol.getAttribute('start'))).toEqual(['1', '3']);
    expect(lists[0]?.querySelectorAll('li')[1]?.textContent).toBe(
      'Post shifts, copied from last week.',
    );
    expect(sheet.querySelector('strong')?.textContent).toBe('two jobs');
    expect(view.baseElement.querySelector('script, img, a')).toBeNull();
    expect(sheet.textContent).toContain('<script>alert(1)</script>');
    expect(sheet.textContent).toContain('a link');
    const [close] = within(sheet).getAllByRole('button', { name: 'Close' }).slice(-1);
    if (!close) throw new Error('No Close');
    fireEvent.click(close);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps Open questions as the brief’s own text: no second list asks them beside it', () => {
    const asked = 'Which plan, and how long a trial?';
    page({
      ...brief,
      whole: [...(brief.whole ?? []), { heading: 'Open questions', text: `- ${asked}` }],
    });
    expect(screen.queryByText(asked)).toBeNull();
    for (const name of [/Questions from/, /Answer in chat/, /Choose for me/])
      expect(screen.queryByRole('button', { name }) ?? screen.queryByText(name)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Read the whole brief' }));
    const sheet = screen.getByRole('dialog', { name: 'Lantern: the brief' });
    expect(within(sheet).getByRole('heading', { name: 'Open questions' })).toBeTruthy();
    expect(within(sheet).getByText(asked)).toBeTruthy();
  });

  it('reads the whole brief from one button, naming the sections the page does not show', () => {
    page();
    expect(screen.getByText('Also in the brief: The jobs and Read-back')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Read the whole brief' }));
    const sheet = screen.getByRole('dialog', { name: 'Lantern: the brief' });
    expect(
      within(sheet)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['The idea', 'Must do', 'The jobs', 'Read-back']);
    expect(within(sheet).getByText('Lantern is for coordinators.')).toBeTruthy();
  });

  it('asks for a change about the open section in the chat', () => {
    const onAnswer = vi.fn();
    page(brief, { onAnswer, reading: 'what' });
    const sheet = screen.getByRole('dialog', { name: 'What it is' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Ask for a change' }));
    expect(onAnswer).toHaveBeenCalledWith('The brief, The idea');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
