// The agent's first read of brought files: parsed from its opening in the brief's chat, shown on
// the Brief page with a chip per source file (as text, never markup), and only a pointer in the chat.
// Its questions are asked in the "Your turn" card only, never listed here.
import type { Chat } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { firstReadOf, parseFirstRead, withReadPointer } from '../../app/first-read.ts';
import { studioCatalog } from '../i18n/index.ts';
import { FirstReadPanel } from './FirstReadPanel.tsx';

afterEach(cleanup);

const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
const opening = [
  'I read your 6 files.',
  '',
  '## Understood',
  '- Regulars order by 8 pm and collect at the counter `idea.md`, `pickup-flow.png`',
  '- Two people run the counter (`chat/day-2.md`)',
  '## Conflicts',
  '- Your idea says pickup only, but the chat plans delivery — `idea.md` `chat/day-4.md`',
  '## Missing',
  '- What happens to an order nobody collects',
].join('\n');
// An opening written before the questions went to the card only: its Questions section is not read.
const older = [
  opening,
  '## Questions',
  '1. Is delivery part of the first version?',
  '2. Can an order change after 8 pm?',
].join('\n');

describe('the first read', () => {
  it('reads the three parts with their sources', () => {
    const read = parseFirstRead(opening);
    expect(read?.understood).toEqual([
      {
        text: 'Regulars order by 8 pm and collect at the counter',
        sources: ['idea.md', 'pickup-flow.png'],
      },
      { text: 'Two people run the counter', sources: ['chat/day-2.md'] },
    ]);
    expect(read?.conflicts[0]?.sources).toEqual(['idea.md', 'chat/day-4.md']);
    expect(read?.missing).toEqual([
      { text: 'What happens to an order nobody collects', sources: [] },
    ]);
    expect(read?.questions).toEqual([]);
    expect(parseFirstRead(older)?.questions.map((line) => line.text)).toEqual([
      'Is delivery part of the first version?',
      'Can an order change after 8 pm?',
    ]);
    expect(parseFirstRead('## Understood\n- only this')).toBeUndefined();
    expect(parseFirstRead('## Understood\n- this\n## Questions\n1. Q?')).toBeUndefined();
    expect(parseFirstRead('A plain answer.')).toBeUndefined();
  });

  it('is found only in the brief’s own chat, and the chat keeps a pointer instead', () => {
    // An opening that asked nothing: the pointer claims no questions, only where they would be.
    const chat = {
      page: 'brief',
      messages: [
        { from: 'you', text: 'Start the brief from my files in plan/sources/.' },
        { from: 'agent', text: opening },
      ],
    } as unknown as Chat;
    expect(firstReadOf(chat)?.at).toBe(1);
    expect(firstReadOf({ ...chat, page: 'plan' })).toBeUndefined();
    const pointed = withReadPointer(chat, translator.t.bind(translator, 'en'));
    expect(pointed.messages[1]?.text).toBe(
      'My first read of your files is on the Brief page: what I understood, and what conflicts or is missing. When I need you to decide something, I ask in its Your turn card.',
    );
  });

  it('an older opening keeps its questions in the chat, once, under the pointer', () => {
    const chat = {
      page: 'brief',
      messages: [{ from: 'agent', text: older }],
    } as unknown as Chat;
    const pointed = withReadPointer(chat, translator.t.bind(translator, 'en'));
    expect(pointed.messages[0]?.text).toBe(
      [
        'My first read of your files is on the Brief page: what I understood, and what conflicts or is missing. My first questions, to answer here in the chat:',
        '1. Is delivery part of the first version?',
        '2. Can an order change after 8 pm?',
      ].join('\n'),
    );
  });

  it('lists no questions: the card asks them', () => {
    const read = parseFirstRead(older);
    render(
      <I18nProvider translator={translator}>
        {read && <FirstReadPanel read={read} agent="Claude" />}
      </I18nProvider>,
    );
    expect(screen.getByText('What I took from your files')).toBeTruthy();
    expect(screen.queryByText(/Is delivery/)).toBeNull();
    expect(screen.queryByText(/First questions|Answer in the chat/)).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it('shows file names and the agent’s words as text, never markup', () => {
    const read = parseFirstRead(
      opening.replace('`idea.md`, ', '`<img src=x onerror=alert(1)>.md`, '),
    );
    const { container } = render(
      <I18nProvider translator={translator}>
        {read && <FirstReadPanel read={read} agent="Claude" />}
      </I18nProvider>,
    );
    expect(screen.getByText('What I took from your files')).toBeTruthy();
    expect(screen.getByText('Claude · first read')).toBeTruthy();
    expect(screen.getByText('<img src=x onerror=alert(1)>.md')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it('reads long runs of spaces and separators in linear time', () => {
    const run = ' '.repeat(200_000);
    const text = [
      `## Understood${run}x`,
      '## Understood',
      `- a point${run}x`,
      `- ends in separators \`a.md\`${' (—'.repeat(100_000)}`,
      `## Missing${run}`,
      '- One',
    ].join('\r\n');
    const started = performance.now();
    const read = parseFirstRead(text);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(read?.understood.map((line) => line.text)).toEqual(['a point x', 'ends in separators']);
    expect(read?.missing.map((line) => line.text)).toEqual(['One']);
    expect(
      parseFirstRead('## Understood\n- see (the menu)\n## Missing\n- Q')?.understood[0]?.text,
    ).toBe('see (the menu)');
  });
});
